/**
 * Android Digital Asset Links (PROD readiness item 10, round 17): lets the rider and driver apps
 * claim www.saaradhigo.com links once they declare App Links. The certificate fingerprints come
 * from the server's environment (SSM `<env>/web/ANDROID_ASSETLINKS_RIDER_SHA256` and
 * `..._DRIVER_SHA256`, comma-separated SHA-256 values: Play app signing first, then the upload
 * key), so no build is needed to change them. With none set the file does not exist (404).
 */
const APPS: Array<[string, string]> = [
  ['com.saaradhigo.rider', 'ANDROID_ASSETLINKS_RIDER_SHA256'],
  ['com.saaradhigo.driver', 'ANDROID_ASSETLINKS_DRIVER_SHA256'],
];

const SHA256 = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export function fingerprints(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => SHA256.test(s));
}

export function assetLinks(env: Record<string, string | undefined>) {
  return APPS.flatMap(([pkg, key]) => {
    const certs = fingerprints(env[key]);
    return certs.length
      ? [{
          relation: ['delegate_permission/common.handle_all_urls'],
          target: { namespace: 'android_app', package_name: pkg, sha256_cert_fingerprints: certs },
        }]
      : [];
  });
}
