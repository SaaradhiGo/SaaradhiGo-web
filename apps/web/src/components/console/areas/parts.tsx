'use client';

import { type ReactNode, useEffect, useState } from 'react';

import { api, ApiError } from '@/lib/api';

export const APPROVAL_SELF = 'You can approve this yourself (self-approval is on until launch)';
/** Self-approval is on, but only for a request nobody else can check (the server's rule). */
export const APPROVAL_SELF_IF_ALONE = 'Self-approval is on until launch, for requests no other admin can approve';
export const approvalOther = (n: number) =>
  `Another admin approves this (${n} can); self-approval applies only when nobody else can`;
export const APPROVAL_SECOND = 'Needs a second admin to approve';

/** Who can approve one request, worked out by the server for it (the preview's `approval`). */
export type ApprovalOutlook = { self_approval: boolean; other_checkers: number };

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

/** With `outlook` (one request's preview) it says what the approve button will do; without it,
 * the switch, worded so it never promises a self-approval the server would refuse. */
export function ApprovalLabel({ outlook }: { outlook?: ApprovalOutlook | null }) {
  const on = useSelfApproval();
  let text: string | null = null;
  if (outlook) text = outlook.self_approval ? APPROVAL_SELF : approvalOther(outlook.other_checkers);
  else if (on !== null) text = on ? APPROVAL_SELF_IF_ALONE : APPROVAL_SECOND;
  if (text === null) return null;
  return <p className="sa-approval" role="note">{text}</p>;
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
