'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { FormEvent, ReactNode } from 'react';
import { Drawer, Empty, ErrorState, Skeleton } from '@/components/console/ui';
import { docDate } from '@/lib/area/format';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { docState } from '@/lib/fleet';

const TABS = [
  { href: '/ops/fleet', label: 'Owners' },
  { href: '/ops/fleet/vehicles', label: 'Vehicles' },
  { href: '/ops/fleet/drivers', label: 'Drivers' },
  { href: '/ops/fleet/engagements', label: 'Engagements' },
  { href: '/ops/fleet/shifts', label: 'Shifts' },
  { href: '/ops/fleet/documents', label: 'Document expiry' },
  { href: '/ops/fleet/charge', label: 'Charge' },
  { href: '/ops/fleet/shortfalls', label: 'Shortfalls' },
] as const;

export function FleetNav() {
  const pathname = usePathname() ?? '';
  const current = TABS.find((t) => (t.href === '/ops/fleet'
    ? pathname === t.href || pathname.startsWith('/ops/fleet/owners')
    : pathname === t.href || pathname.startsWith(`${t.href}/`)))?.href;
  return (
    <nav className="ops-subnav" aria-label="Fleet">
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className="ops-subnav__link" aria-current={current === t.href ? 'page' : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Loading, failed or empty, said plainly; otherwise the children. */
export function Loaded({ rows, error, onRetry, empty, children }: {
  rows: unknown[] | null; error: string | null; onRetry: () => void; empty: { title: string; detail?: string }; children: ReactNode;
}) {
  if (error) return <ErrorState title="This could not be loaded" detail={error} onRetry={onRetry} />;
  if (!rows) return <Skeleton kind="row" count={5} />;
  if (rows.length === 0) return <Empty title={empty.title} detail={empty.detail} />;
  return <>{children}</>;
}

/** A document date with its state beside it: red when expired or within 7 days. */
export function DocDateCell({ iso }: { iso: string | null | undefined }) {
  const st = docState(iso);
  if (!iso) return <span>Not recorded</span>;
  return (
    <span className="ops-fleet-doc">
      <span className="sg-num">{docDate(iso)}</span>{' '}
      {st && st.tone !== 'good' ? <StatusChip tone={st.tone}>{st.word}</StatusChip> : null}
    </span>
  );
}

/** One form in a drawer: Save is the gold button, the server's refusal is shown as it came. */
export function FormDrawer({ open, title, submit, busy, error, onClose, onSubmit, children }: {
  open: boolean; title: string; submit: string; busy: boolean; error: string | null;
  onClose: () => void; onSubmit: () => void; children: ReactNode;
}) {
  const formId = `fleet-form-${title.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <Drawer
      open={open}
      title={title}
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={onClose}>Cancel</button>
          <button type="submit" form={formId} className="sg-btn sg-btn--primary sg-btn--sm" disabled={busy}>{busy ? 'Saving…' : submit}</button>
        </>
      )}
    >
      <form id={formId} className="ops-form" onSubmit={(e: FormEvent) => { e.preventDefault(); onSubmit(); }}>
        {children}
        {error ? <p className="alert-error" role="alert">{error}</p> : null}
      </form>
    </Drawer>
  );
}

export function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div>
      <label className="ops-form__label" htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}
