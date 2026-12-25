#!/usr/bin/env bash
# Build the web image for one AWS environment (linux/arm64, natively on the arm64 runner; Next.js bakes the
# NEXT_PUBLIC_* URLs in, so QA and production images differ), record its digest in SSM, then roll
# it out: QA runs the server's deploy.sh through SSM Run Command; production refreshes the app group
# (backend + web on the same instances) and rolls back to the previous digest if that or the smoke
# test fails. Infrastructure: SaaradhiGo-backend/infra (production, qa).
#   usage: aws-web-deploy.sh <qa|prod>   (env: AWS_REGION, GITHUB_SHA, SMOKE=true|false)
set -euo pipefail
ENV_NAME="$1"
# Separate registries: QA's role can only write saaradhigo-qa/*, never what production deploys.
if [ "$ENV_NAME" = "qa" ]; then
  REPO=saaradhigo-qa/web; SSM=/saaradhigo/qa; SITE=https://www.qa.saaradhigo.com; API=api.qa.saaradhigo.com
else
  # India production is on saaradhigo.com, the US on us.saaradhigo.com (round 17: saaradhigo.in was never ours).
  REPO=saaradhigo/web; SSM=/saaradhigo/production; SITE=https://www.saaradhigo.com; API=api.saaradhigo.com
fi
URI="$(aws sts get-caller-identity --query Account --output text).dkr.ecr.${AWS_REGION}.amazonaws.com/${REPO}"
TAG="${ENV_NAME}-${GITHUB_SHA}"

# Normally the backend deploy creates the registry (with its keep-the-last-10 rule) first.
aws ecr describe-repositories --repository-names "$REPO" >/dev/null 2>&1 || \
  aws ecr create-repository --repository-name "$REPO" --image-tag-mutability IMMUTABLE \
    --image-scanning-configuration scanOnPush=true --encryption-configuration encryptionType=AES256 \
    --tags Key=project,Value=saaradhigo >/dev/null

digest_of() {
  aws ecr describe-images --repository-name "$REPO" --image-ids "imageTag=$1" \
    --query 'imageDetails[0].imageDigest' --output text 2>/dev/null || true
}

DIGEST=$(digest_of "$TAG")
if [ -z "$DIGEST" ] || [ "$DIGEST" = "None" ]; then
  aws ecr get-login-password | docker login --username AWS --password-stdin "${URI%%/*}"
  # Every NEXT_PUBLIC_* value in Parameter Store (flags, the Maps browser key, ...) is baked into
  # this build through a BuildKit secret file, so Parameter Store is the one place to set them.
  PUBLIC_ENV=$(mktemp)
  trap 'rm -f "$PUBLIC_ENV"' EXIT
  aws ssm get-parameters-by-path --path "$SSM/web/" --with-decryption \
    --query 'Parameters[*].[Name,Value]' --output json \
    | jq -r '.[] | (.[0] | split("/") | last) as $k | select($k | startswith("NEXT_PUBLIC_"))
             | "export \($k)=\(.[1] | @sh)"' > "$PUBLIC_ENV"
  echo "web ($ENV_NAME) build values: $(cut -d= -f1 "$PUBLIC_ENV" | sed 's/^export //' | sort | tr '\n' ' ')" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  # QA and production are Graviton, so the image is linux/arm64 only, built natively on GitHub's
  # arm64 runner (ops-console.yml). The old QEMU arm64 half froze npm ci (16 and 18 Dec) and crashed
  # Node with "Illegal instruction" (24 Dec). Layers are cached per environment in the GitHub
  # Actions cache; each attempt is capped at 25 minutes and a failed attempt is retried once.
  [ "$(uname -m)" = "aarch64" ] || { echo "::error::build on an arm64 runner (no QEMU)"; exit 1; }
  build() {
    timeout --signal=INT --kill-after=60 25m docker buildx build apps/web -f apps/web/Dockerfile.production \
      --platform linux/arm64 --provenance=false \
      --cache-from "type=gha,scope=web-$ENV_NAME" --cache-to "type=gha,scope=web-$ENV_NAME,mode=max" \
      --secret "id=public_env,src=$PUBLIC_ENV" \
      --build-arg "PUBLIC_ENV_SHA=$(sha256sum "$PUBLIC_ENV" | cut -c1-16)" \
      --build-arg "NEXT_PUBLIC_SITE_URL=$SITE" \
      --build-arg "NEXT_PUBLIC_API_BASE_URL=https://$API/api/v1" \
      --build-arg "NEXT_PUBLIC_WS_BASE_URL=wss://$API" \
      -t "${URI}:${TAG}" --push
  }
  if ! build; then
    # Tags are immutable: if attempt 1 got as far as pushing, use that image instead of rebuilding.
    D=$(digest_of "$TAG")
    if [ -z "$D" ] || [ "$D" = "None" ]; then
      echo "::warning title=web image build::attempt 1 failed or passed 25 minutes; retrying once"
      build
    fi
  fi
  DIGEST=$(digest_of "$TAG")
fi
IMAGE="${URI}@${DIGEST}"
PREVIOUS=$(aws ssm get-parameter --name "$SSM/deploy/web_image" --query Parameter.Value --output text 2>/dev/null || echo "")
echo "web ($ENV_NAME): $IMAGE (previous: ${PREVIOUS:-none})" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
record() { aws ssm put-parameter --name "$SSM/deploy/web_image" --type String --value "$1" --overwrite >/dev/null; }

if [ "$ENV_NAME" = "qa" ]; then
  record "$IMAGE"
  ID=$(aws ec2 describe-instances --filters Name=tag:Name,Values=saaradhigo-qa-server Name=instance-state-name,Values=running \
    --query 'Reservations[0].Instances[0].InstanceId' --output text)
  if [ "$ID" = "None" ] || [ -z "$ID" ]; then
    echo "::notice::No QA server yet (the backend's deploy-qa creates it); the image is recorded for its first boot."
    exit 0
  fi
  CMD=$(aws ssm send-command --instance-ids "$ID" --document-name AWS-RunShellScript --timeout-seconds 1200 \
    --parameters 'commands=["/opt/saaradhigo/deploy.sh"]' --query Command.CommandId --output text)
  STATUS=Pending
  for _ in $(seq 1 120); do
    sleep 10
    STATUS=$(aws ssm get-command-invocation --command-id "$CMD" --instance-id "$ID" --query Status --output text 2>/dev/null || echo Pending)
    case "$STATUS" in Pending|InProgress|Delayed) ;; *) break ;; esac
  done
  echo "QA deploy: $STATUS"
  [ "$STATUS" = "Success" ]
  exit 0
fi

# Production: roll the app group (backend + web). Wait for a refresh the backend deploy started.
ASG=saaradhigo-prod-app
refresh_status() {
  aws autoscaling describe-instance-refreshes --auto-scaling-group-name "$ASG" --max-records 1 \
    --query 'InstanceRefreshes[0].Status' --output text
}
roll() {
  record "$1"
  for _ in $(seq 1 60); do
    case "$(refresh_status)" in Pending|InProgress|Cancelling|RollbackInProgress) sleep 20 ;; *) break ;; esac
  done
  DESIRED=$(aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names "$ASG" \
    --query 'AutoScalingGroups[0].DesiredCapacity' --output text)
  if [ "$DESIRED" = "0" ]; then
    # First web release: bring the app group up (Terraform keeps min 2 from now on: web_ready).
    if aws ssm get-parameter --name "$SSM/deploy/backend_image" >/dev/null 2>&1; then
      aws autoscaling update-auto-scaling-group --auto-scaling-group-name "$ASG" --min-size 2 --desired-capacity 2
    fi
    return 0
  fi
  aws autoscaling start-instance-refresh --auto-scaling-group-name "$ASG" \
    --preferences '{"MinHealthyPercentage": 50, "InstanceWarmup": 240}' >/dev/null
  for _ in $(seq 1 90); do
    case "$(refresh_status)" in
      Successful) return 0 ;;
      Failed|Cancelled|RollbackSuccessful|RollbackFailed) return 1 ;;
    esac
    sleep 20
  done
  return 1
}
smoke() {
  [ "${SMOKE:-false}" != "true" ] && return 0
  for _ in 1 2 3 4 5; do curl -fsS --max-time 10 -o /dev/null "$SITE/robots.txt" && return 0; sleep 15; done
  return 1
}
if roll "$IMAGE" && smoke; then
  echo "production-in web is on $IMAGE" >> "${GITHUB_STEP_SUMMARY:-/dev/null}"
  exit 0
fi
echo "::error::web rollout or smoke test failed; rolling back to ${PREVIOUS:-nothing}"
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$IMAGE" ]; then roll "$PREVIOUS" || true; fi
exit 1
