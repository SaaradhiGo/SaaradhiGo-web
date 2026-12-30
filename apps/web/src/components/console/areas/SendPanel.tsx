'use client';

import Link from 'next/link';
import { useId, useState } from 'react';

import { PageLink } from '@/components/console/PageLink';
import { FitBox, Skeleton } from '@/components/console/ui';
import { impactFigures, type AreaPreview } from '@/lib/areaBuilder';
import { interpretWrite } from '@/lib/trips';
import { transitionWords } from '@/lib/zones';
import { ApprovalLabel, serverMessage } from './parts';

/** The impact preview, the reason and "Send for approval". Nothing exists until it is approved. */
export function SendPanel({ preview, error, send, blocked }: {
  preview: AreaPreview | null;
  /** Why the preview could not be worked out. */
  error: string | null;
  send: (reason: string) => Promise<unknown>;
  /** A reason the request cannot be sent yet, or null. */
  blocked?: string | null;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState<{ text: string; id: number | null } | null>(null);
  const id = useId();

  async function submit() {
    setBusy(true); setFailed(null);
    try {
      const body = await send(reason.trim()) as Parameters<typeof interpretWrite>[0] & { duplicate?: boolean };
      const r = interpretWrite(body, 'The area was created.');
      setSent({ text: body?.duplicate ? `Already sent · request #${r.requestId}` : r.message, id: r.requestId });
    } catch (err) {
      setFailed(serverMessage(err, 'That did not go through. Nothing was changed.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ops-card sa-impact" aria-label="Impact preview">
      <header className="sa-impact__head">
        <h2>Impact preview</h2>
        <ApprovalLabel outlook={preview?.approval} />
      </header>
      {error ? (
        <div className="ops-note ops-note--warn" role="status"><b>The preview could not be worked out.</b> {error}</div>
      ) : !preview ? (
        <div className="ops-skel-rows" aria-busy="true"><span className="sr-only">Working out what this area changes</span><Skeleton kind="row" count={2} /></div>
      ) : (
        <>
          <ul className="sa-figures">
            {impactFigures(preview).map((f) => <li key={f.label}><b>{f.value.toLocaleString('en')}</b><span>{f.label}</span></li>)}
          </ul>
          {preview.transitions.length > 0 ? (
            <FitBox>
              <table className="ops-table ops-table--compact ops-table--auto">
                <caption className="sr-only">Recent trips that would change area</caption>
                <thead><tr><th scope="col">Area now → area after</th><th scope="col" className="num">Trips</th></tr></thead>
                <tbody>
                  {preview.transitions.map((t) => (
                    <tr key={`${t.from}-${t.to}`}><th scope="row">{transitionWords(t)}</th><td className="num">{t.trips.toLocaleString('en')}</td></tr>
                  ))}
                </tbody>
              </table>
            </FitBox>
          ) : null}
          {sent ? (
            <div className="ops-confirm" role="status">
              <b>{sent.text}</b>
              <span>
                {sent.id ? <PageLink page="approvals" href={`/ops/approvals?id=${sent.id}`}>Open the request</PageLink> : null}{' '}
                <Link href="/ops/zones" className="ops-linkbtn">Back to service areas</Link>
              </span>
            </div>
          ) : (
            <div className="sa-send">
              <label className="sr-only" htmlFor={id}>Reason for the checker (required)</label>
              <input id={id} className="input" placeholder="Reason for the checker (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => void submit()}
                disabled={busy || reason.trim().length < 5 || Boolean(blocked)}>
                {busy ? 'Sending…' : 'Send for approval'}
              </button>
            </div>
          )}
          {!sent && blocked ? <p className="help m-0" role="status">{blocked}</p> : null}
          {failed ? <div className="alert-error" role="alert">{failed}</div> : null}
        </>
      )}
    </section>
  );
}
