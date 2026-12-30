'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { api, ApiError } from '@/lib/api';

export const APPROVAL_SELF = 'You can approve this yourself (self-approval is on until launch)';
export const APPROVAL_SECOND = 'Needs a second admin to approve';

/** The real setting, never assumed: null until the server answers (or when it will not). */
export function useSelfApproval(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => {
    let live = true;
    api.get<{ on?: boolean }>('/approvals/admin/self-approval/')
      .then((r) => { if (live && typeof r?.on === 'boolean') setOn(r.on); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return on;
}

export function ApprovalLabel() {
  const on = useSelfApproval();
  if (on === null) return null;
  return <p className="sa-approval" role="note">{on ? APPROVAL_SELF : APPROVAL_SECOND}</p>;
}

export const serverMessage = (err: unknown, fallback: string) =>
  (err instanceof ApiError && err.fromServer ? err.message : fallback);

export function Segmented<K extends string>({ label, options, value, onChange }: {
  label: string;
  options: { key: K; label: string; disabled?: boolean }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <div className="sa-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.key} type="button" className="sa-seg__btn" aria-pressed={value === o.key} disabled={o.disabled}
          onClick={() => onChange(o.key)}>{o.label}</button>
      ))}
    </div>
  );
}

export function WorkedOut({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <section aria-label="Worked out for you">
      <h3 className="sa-label">Worked out for you <span className="muted">read-only</span></h3>
      <dl className="sa-facts">
        {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
    </section>
  );
}
