'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { withScope } from '@/lib/adminScope';
import { waitingLabel } from '@/lib/drivers';
import { type StepProgress, stepProgressLabel } from '@/lib/kycReview';
import { docDate } from '@/lib/area/format';
import { refOf } from '@/lib/refs';
import { FitBox, Skeleton } from '@/components/console/ui';

/**
 * Round 14 (owner): applications still signing up in the driver app, before any document is
 * there to review. Read-only: progress through the six setup steps and how long they have been
 * at it. Review actions belong to the queue above, once documents exist.
 */
export type SigningUpRow = {
  id: number;
  ref?: string | null;
  user_details?: { full_name?: string | null } | null;
  home_city?: { name?: string | null } | null;
  joined_at?: string | null;
  waiting_seconds?: number | null;
  steps?: StepProgress | null;
};
type Page = { count: number; results: SigningUpRow[] };

export const SIGNING_UP_PATH = '/driver/admin/kyc-queue/?stage=signing_up&page_size=50';

export function SigningUpList() {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setPage(await api.get<Page>(withScope(SIGNING_UP_PATH)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const count = page?.count ?? 0;
  return (
    <section className="ops-card mt-4" aria-labelledby="kyc-signing-up">
      <header className="ops-card__head">
        <div>
          <h2 id="kyc-signing-up">Still signing up{page ? ` · ${count}` : ''}</h2>
          <p>Drivers who have not finished the app&apos;s setup. They join the queue above when their documents are in.</p>
        </div>
      </header>
      {page === null && !error ? (
        <div className="ops-skel-rows" aria-busy="true"><Skeleton kind="row" count={3} /></div>
      ) : error ? (
        <div>
          <p className="alert-error" role="alert">Applications still signing up could not be loaded. {error}</p>
          <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => void load()}>Try again</button>
        </div>
      ) : page!.results.length === 0 ? (
        <p className="ops-list__empty">Nobody is part-way through signing up.</p>
      ) : (
        <FitBox className="ops-list__table">
          <table className="ops-table ops-table--compact">
            <caption className="sr-only">Applications still signing up</caption>
            <thead>
              <tr>
                <th scope="col">Driver</th><th scope="col">City</th><th scope="col">Progress</th>
                <th scope="col">Joined</th><th scope="col" className="num">Signing up for</th>
              </tr>
            </thead>
            <tbody>
              {page!.results.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/ops/drivers/${r.id}`}>{r.user_details?.full_name || 'Driver'}</Link>{' '}
                    <span className="ops-ref sg-num">{refOf(r) !== '—' ? refOf(r) : ''}</span>
                  </td>
                  <td>{r.home_city?.name || <span className="muted">Not known yet</span>}</td>
                  <td>{stepProgressLabel(r.steps)}</td>
                  <td>{docDate(r.joined_at)}</td>
                  <td className="num">{waitingLabel(r.waiting_seconds ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </FitBox>
      )}
    </section>
  );
}
