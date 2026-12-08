'use client';

import { PayoutHoldDrawer } from '@/components/console/drivers/PayoutHoldDrawer';
import { refOf } from '@/lib/refs';
import { PageButtonLink, PageLink } from '@/components/console/PageLink';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { currencySymbol, formatExact } from '@/lib/money';
import { plural } from '@/lib/plural';
import { classWord } from '@/lib/pricingWords';
import { StatusChip, type ChipTone } from '@/components/console/kit/StatusChip';
import {
  type DriverActionKey, type DriverActions, KYC_LABEL, REVIEW_LABEL, documentViewPath, driverName,
  visibleDriverActions, approvedCaveats,
} from '@/lib/drivers';
import { cityTime, words } from '@/lib/trips';
import { DocumentReviewDrawer, DriverActionDrawer, type ReviewTarget } from '@/components/console/DriverActionDrawer';
import { RequirementsPanel, type Requirements } from '@/components/console/drivers/RequirementsPanel';
import { RecordPanel, type RecordTab } from '@/components/console/kit/RecordPanel';
import { Revealable } from '@/components/console/Revealable';
import { LedgerLink } from '@/components/console/finance';
import {
  Column, DataTable, Drawer, Empty, ErrorState, Fact, Facts, PageHeader, Panel, Pill, Skeleton,
} from '@/components/console/ui';
import { DriverRecords } from '@/components/console/drivers/DriverRecords';
import { marketDate } from '@/lib/consoleTime';
import { DocExpiry } from '@/components/console/DocExpiry';

/**
 * One driver: the evidence, the decision, and the record.
 *
 * The documents come first, each with its own review state and its own
 * approve / reject, because a driver is approved on their paperwork and an
 * operator should not be able to approve somebody without having looked.
 * A rejection asks for the reason the driver will read in the app.
 *
 * The action rail is drawn from the server's per-driver answer (`actions`),
 * so a KYC Verifier sees review and approve, City Ops sees suspend and
 * reinstate, and nobody sees a button the server would refuse. Contact
 * details are masked by the server; `Revealable` is the logged way to them.
 * Times are in the driver's home city.
 */
type Doc = {
  key: string; label: string; description?: string; owner: 'driver' | 'vehicle';
  vehicle_id: number | null; present: boolean; recordable: boolean;
  viewable: boolean; url_withheld: boolean; review_state: string; expires?: string | null;
  review: { state: string; reason: string; reviewed_at: string | null; current: boolean;
    created_by?: { label?: string } | null } | null;
};
type AuditRow = { id: number; action: string; created_at: string | null; reason: string;
  created_by?: { label?: string; role?: string } | null };
type Vehicle = {
  id: number; type: string | null; brand: string | null; model: string | null; color: string | null;
  vehicle_number: string | null; status: string; is_active_vehicle: boolean;
  insurance_expiry: string | null; permit_expiry: string | null; fitness_expiry: string | null; puc_expiry: string | null;
};
type Withdrawal = {
  id: number; ref?: string; amount: string; status: string; payout_method: string | null;
  requested_at: string | null; processed_at: string | null; payout_status: string | null; failure_count: number;
};
type Trip = { id: number; status: string | null; pickup_address: string | null; destination_address: string | null;
  requested_at: string | null };

type DriverDetail = {
  id: number; status: string; approved: boolean; ratings: string; total_trips: number;
  doc_status?: string; doc_rejection_reason?: string;
  license_expiry: string | null; upi_id: string | null;
  user: { id: number; phone_number: string | null; full_name: string | null; email: string | null; is_active: boolean | null };
  vehicles: Vehicle[];
  fatigue: { locked: boolean; locked_until: string | null; active_seconds_24h: number } | null;
  cancellations: { last_24h: number; last_7d: number; last_30d: number };
  recent_trips: Trip[];
  earnings: {
    lifetime: string; today: string; this_month: string; wallet_balance: string; currency?: string;
    /** 2 Dec review: the month in the driver's own two figures, and the plan's rule. */
    month_earned?: string | null; month_after_fees?: string | null; month_platform_fee?: string | null; plan_words?: string | null;
  };
  compliance?: { country: string; missing: string[] };
  home_city?: { code: string; name: string; timezone: string } | null;
  kyc_state?: string;
  documents_expired?: boolean;
  joined_at?: string | null;
  documents?: Doc[];
  requirements?: Requirements;
  approval_blockers?: Array<{ code: string; message: string }>;
  ratings_summary?: { average: string; computed_average?: number | null; count: number; low?: number; distribution: Record<string, number> };
  /** The last 10 withdrawal requests, newest first. */
  withdrawals?: Withdrawal[];
  counts?: { sos_total: number; sos_open: number; tickets_total: number; tickets_open: number };
  suspension?: { active: boolean; reason_label?: string; note?: string; created_at?: string | null;
    created_by?: { label?: string } | null; permanent?: boolean };
  status_history?: AuditRow[];
  notes?: Array<{ id: number; body: string; created_at: string | null; created_by?: { label?: string } | null }>;
  approval_requests?: Array<{ id: number; action_key: string; status: string; requested_at: string | null }>;
  audit_trail?: AuditRow[];
  actions?: DriverActions;
};

const TRIP_TONE: Record<string, 'good' | 'bad' | 'wait' | 'neutral'> = {
  completed: 'good', cancelled: 'bad', requested: 'wait', accepted: 'wait', reached: 'wait', in_progress: 'wait',
};
const PAYOUT_TONE: Record<string, ChipTone> = {
  completed: 'good', processed: 'good', approved: 'info', pending: 'info', failed: 'critical', unresolved: 'caution', rejected: 'neutral',
};
const RAIL_LABEL: Record<DriverActionKey, string> = {
  approve: 'Approve to drive', suspend: 'Suspend…', reinstate: 'Reinstate…', note: 'Add a note…',
  deactivate: 'Deactivate permanently…',
};

export default function DriverDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const access = useAdminAccess();
  const [data, setData] = useState<DriverDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ text: string; kind: 'pending' | 'done' } | null>(null);
  const [action, setAction] = useState<DriverActionKey | null>(null);
  const [review, setReview] = useState<{ doc: ReviewTarget; decision: 'approve' | 'reject' } | null>(null);
  const [vehicleChange, setVehicleChange] = useState<Vehicle | null>(null);
  const [adding, setAdding] = useState(false);
  const [payoutChange, setPayoutChange] = useState(false);
  // 25 Nov (owner ruling): a payout hold for a named reason, through a second person.
  const [holding, setHolding] = useState(false);
  const mayHold = can(access, 'finance.payout');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.get<DriverDetail>(`/driver/admin/${id}/full/`));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError && err.fromServer ? err.message : 'We could not load this driver.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void load(); }, [load]);

  if (loading && !data) {
    return (
      <div aria-busy="true" aria-live="polite">
        <span className="sr-only">Loading the driver</span>
        <p className="ops-record-page__back"><Link href="/ops/drivers">All drivers</Link></p>
        <PageHeader title="Driver" />
        <div className="ops-review"><Skeleton kind="block" /><Skeleton kind="block" /></div>
      </div>
    );
  }
  if (error || !data) {
    return (
      <>
        <p className="ops-record-page__back"><Link href="/ops/drivers">All drivers</Link></p>
        <PageHeader title="Driver" />
        <ErrorState title="This driver could not be loaded" detail={error ?? undefined} onRetry={() => void load()} />
      </>
    );
  }

  const name = driverName(data.user, data.id);
  const tz = data.home_city?.timezone ?? null;
  const when = (iso: string | null | undefined) => cityTime(iso, tz, { zone: true });
  const target = { type: 'driver', id: data.id } as const;
  const suspended = Boolean(data.suspension?.active);
  const rail = visibleDriverActions(data.actions, access, { approved: data.approved, suspended });
  const mayReview = data.actions?.review_documents ?? false;
  const mayVehicles = data.actions?.vehicles ?? false;
  // Adding a vehicle and changing payout details are driver.write, as the vehicle switch is.
  const mayWrite = data.actions ? data.actions.vehicles : can(access, 'driver.write');
  const country = (data.compliance?.country ?? data.home_city?.code ?? '').split('-')[0];
  const sym = currencySymbol(data.earnings.currency ?? (country === 'US' ? 'USD' : 'INR'));
  const [kycLabel, kycTone] = KYC_LABEL[data.kyc_state ?? ''] ?? [words(data.kyc_state), 'neutral'];
  const documents = data.documents ?? [];
  const blockers = data.approval_blockers ?? [];
  const done = (text: string, kind: 'pending' | 'done' = 'done') => { setNotice({ text, kind }); void load(); };

  const docGroups: Array<[string, Doc[]]> = [
    ['Driver documents', documents.filter((d) => d.owner === 'driver')],
    ...data.vehicles.filter((v) => v.status !== 'archived').map((v): [string, Doc[]] => [
      `Vehicle · ${v.vehicle_number || 'No plate yet'}${v.is_active_vehicle ? ' (active)' : ''}`,
      documents.filter((d) => d.owner === 'vehicle' && d.vehicle_id === v.id),
    ]),
  ];

  // Fetched on click, not carried in the page (AUDIT 27.78): the server checks
  // pii.view at the driver's city, audits the open and returns a five-minute
  // URL. The tab is opened first, inside the click, so a popup blocker allows
  // it, and pointed at the document once the URL arrives.
  const openDocument = async (doc: Doc) => {
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    try {
      const { url } = await api.get<{ url: string }>(documentViewPath(data.id, doc));
      if (tab) tab.location.href = url;
      else window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      tab?.close();
      setNotice({ text: err instanceof ApiError && err.fromServer ? err.message : 'The document could not be opened.', kind: 'done' });
    }
  };

  const tripColumns: Column<Trip>[] = [
    { key: 'id', label: 'Trip', width: '5rem', render: (t) => <PageLink page="trips" href={`/ops/trips/${t.id}`}>{refOf(t) !== '—' ? refOf(t) : 'Trip'}</PageLink> },
    { key: 'status', label: 'Status', width: '8rem', render: (t) => <Pill tone={TRIP_TONE[t.status ?? ''] ?? 'neutral'}>{words(t.status)}</Pill> },
    { key: 'route', label: 'Pickup → drop', render: (t) => <span>{t.pickup_address || '—'} <span className="muted">→</span> {t.destination_address || '—'}</span> },
    { key: 'when', label: 'Requested', num: true, width: '10rem', render: (t) => cityTime(t.requested_at, tz) },
  ];
  const vehicleColumns: Column<Vehicle>[] = [
    { key: 'plate', label: 'Vehicle', render: (v) => <span>{v.vehicle_number || 'No plate yet'}{v.is_active_vehicle ? <> <Pill tone="good">active</Pill></> : null}</span> },
    { key: 'kind', label: 'Type', width: '7rem', render: (v) => v.type ?? '—' },
    { key: 'make', label: 'Make', hideBelow: 1280, render: (v) => [v.brand, v.model, v.color].filter(Boolean).join(' · ') || '—' },
    { key: 'status', label: 'Status', width: '8rem', render: (v) => <Pill tone={v.status === 'active' ? 'good' : 'neutral'}>{words(v.status)}</Pill> },
    ...(mayVehicles ? [{
      key: 'act', label: <span className="sr-only">Change</span>, width: '8.5rem',
      render: (v: Vehicle) => (
        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => setVehicleChange(v)}>
          {v.status === 'active' ? 'Deactivate…' : 'Activate…'}
          <span className="sr-only"> vehicle {v.vehicle_number || v.id}</span>
        </button>
      ),
    }] : []),
  ];
  const payoutColumns: Column<Withdrawal>[] = [
    { key: 'ref', label: 'Payout', width: '9rem', render: (w) => (refOf(w) !== '—' ? <span className="sg-num">{refOf(w)}</span> : 'Withdrawal') },
    { key: 'amount', label: 'Amount', num: true, width: '8rem', render: (w) => formatExact(w.amount, data.earnings.currency ?? (country === 'US' ? 'USD' : 'INR')) ?? `${sym}${w.amount}` },
    { key: 'status', label: 'Status', width: '9rem', render: (w) => <StatusChip tone={PAYOUT_TONE[w.status] ?? 'neutral'}>{words(w.status)}</StatusChip> },
    { key: 'how', label: 'To', width: '6rem', hideBelow: 1100, render: (w) => (w.payout_method ? words(w.payout_method).toUpperCase() : '—') },
    { key: 'when', label: 'Asked', num: true, width: '10rem', render: (w) => cityTime(w.requested_at, tz) },
  ];
  const auditColumns: Column<AuditRow>[] = [
    { key: 'when', label: 'When', width: '10rem', render: (r) => when(r.created_at) },
    { key: 'what', label: 'What', width: '13rem', render: (r) => words(r.action) },
    { key: 'why', label: 'Reason', render: (r) => r.reason || <span className="muted">—</span> },
    { key: 'who', label: 'By', width: '10rem', hideBelow: 1100, render: (r) => r.created_by?.label || '—' },
  ];

  const tabs: RecordTab[] = [
    { key: 'overview', label: 'Overview', content: (
<div className="grid gap-4">
          <Panel title="Record">
            <Facts>
              <Fact label="Rating">
                {Number(data.ratings) > 0 && (data.ratings_summary?.count ?? 1) > 0 ? Number(data.ratings).toFixed(2) : '— · no rated trips yet'}
                {data.ratings_summary ? ` · ${data.ratings_summary.count} rating${data.ratings_summary.count === 1 ? '' : 's'}` : ''}
              </Fact>
              <Fact label="Trips">{data.total_trips}</Fact>
              <Fact label="Cancellations">{data.cancellations.last_24h} in 24h · {data.cancellations.last_7d} in 7d · {data.cancellations.last_30d} in 30d</Fact>
              <Fact label="SOS">
                <PageLink page="safety" href="/ops/safety-ops">{data.counts?.sos_total ?? 0} total, {data.counts?.sos_open ?? 0} open</PageLink>
              </Fact>
              <Fact label="Tickets">
                <PageLink page="support" href="/ops/support">{data.counts?.tickets_total ?? 0} total, {data.counts?.tickets_open ?? 0} open</PageLink>
              </Fact>
              <Fact label="Licence expiry">{data.license_expiry ? marketDate(data.license_expiry, (data.home_city?.code ?? 'IN').split('-')[0]) : 'Not set'}{data.documents_expired ? ' · a document has expired' : ''}</Fact>
              <Fact label="Joined">{when(data.joined_at)}</Fact>
              <Fact label="Account active">{data.user.is_active ? 'Yes' : 'No'}</Fact>
            </Facts>
          </Panel>
          {data.ratings_summary ? (
            <Panel title="Ratings">
              {data.ratings_summary.count === 0 ? (
                <p className="help m-0">No rated trips yet.</p>
              ) : (
                <Facts>
                  <Fact label="Average">{Number(data.ratings_summary.average).toFixed(2)} from {plural(data.ratings_summary.count, 'rating')}</Fact>
                  <Fact label="Stars">{['5', '4', '3', '2', '1'].map((n) => `${n}★ ${data.ratings_summary?.distribution[n] ?? 0}`).join(' · ')}</Fact>
                  {data.ratings_summary.low ? <Fact label="Low ratings">{plural(data.ratings_summary.low, 'trip')} rated 1 or 2 stars</Fact> : null}
                </Facts>
              )}
            </Panel>
          ) : null}
          <Panel title="Vehicles" flush action={mayWrite ? (
            <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setAdding(true)}>Add vehicle…</button>
          ) : undefined}>
            {data.vehicles.length === 0 ? (
              <Empty title="No vehicle on file" detail="A driver cannot be approved without one." />
            ) : (
              <>
              <DataTable caption="Vehicles" rows={data.vehicles.filter((v) => v.status !== 'archived')} columns={vehicleColumns} rowKey={(v) => v.id} density="compact" maxHeight={false} />
              {data.vehicles.some((v) => v.status === 'archived') ? (
                <>
                  <h3 className="ops-subhead">History · earlier vehicles</h3>
                  <DataTable caption="Earlier vehicles (archived)" rows={data.vehicles.filter((v) => v.status === 'archived')}
                    columns={vehicleColumns.filter((c) => c.key !== 'act')} rowKey={(v) => v.id} density="compact" maxHeight={false} />
                </>
              ) : null}
              </>
            )}
          </Panel>
          <Panel title="Recent trips" flush>
            {data.recent_trips.length === 0 ? (
              <Empty title="No trips yet" />
            ) : (
              <DataTable caption="This driver's recent trips" rows={data.recent_trips.slice(0, 10)} columns={tripColumns} rowKey={(t) => t.id} density="compact" maxHeight={false} />
            )}
          </Panel>
</div>
    ) },
    { key: 'documents', label: 'Documents', content: (
<div className="grid gap-4">
          {data.requirements ? <RequirementsPanel driverId={data.id} req={data.requirements} may={mayReview} onDone={(t) => done(t)} /> : null}
          {docGroups.map(([title, docs]) => (
            <Panel key={title} title={title}>
              {docs.length === 0 ? (
                <p className="help m-0">Nothing required here.</p>
              ) : docs.map((doc) => {
                const [label, tone] = REVIEW_LABEL[doc.review_state] ?? [words(doc.review_state), 'neutral'];
                const reviewTarget: ReviewTarget = { key: doc.key, label: doc.label, owner: doc.owner, vehicle_id: doc.vehicle_id };
                return (
                  <div className="ops-doc ops-doc--review" key={`${doc.owner}-${doc.vehicle_id ?? 0}-${doc.key}`}>
                    <span className={`ops-doc__tick ${doc.present ? 'is-on' : 'is-off'}`} aria-hidden="true">{doc.present ? '✓' : '!'}</span>
                    <span className="ops-doc__text">
                      <b>{doc.label} <Pill tone={tone}>{label}</Pill></b>
                      {doc.expires ? <DocExpiry iso={doc.expires} country={(data.home_city?.code ?? 'IN').split('-')[0]} /> : null}
                      <span>
                        {!doc.recordable ? 'Required, but there is nowhere to store it: cannot be satisfied'
                          : doc.review?.current && doc.review.state === 'rejected' ? `Rejected: ${doc.review.reason}`
                            : doc.present ? doc.description || 'On file' : 'Not uploaded'}
                      </span>
                    </span>
                    {doc.present && doc.viewable ? (
                      <button type="button" className="ops-doc__open" onClick={() => void openDocument(doc)}>
                        Open<span className="sr-only"> {doc.label}</span>
                      </button>
                    ) : <span className="ops-doc__missing">
                      {!doc.present ? 'Missing' : doc.url_withheld ? 'Needs PII access in this city' : 'No link'}
                    </span>}
                    {mayReview && doc.present ? (
                      <span className="ops-form__row">
                        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" disabled={doc.review_state === 'approved'}
                          onClick={() => setReview({ doc: reviewTarget, decision: 'approve' })}>
                          Approve<span className="sr-only"> {doc.label}</span>
                        </button>
                        <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm"
                          onClick={() => setReview({ doc: reviewTarget, decision: 'reject' })}>
                          Reject…<span className="sr-only"> {doc.label}</span>
                        </button>
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </Panel>
          ))}
          <DriverRecords driverId={data.id} may={mayReview} />
</div>
    ) },
    { key: 'money', label: 'Money', content: (
<div className="grid gap-4">
          <Panel title="Money" action={(mayWrite && country === 'IN') || mayHold ? (
            <span className="ops-row-actions">
              {mayWrite && country === 'IN' ? <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setPayoutChange(true)}>Change payout details…</button> : null}
              {mayHold ? <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setHolding(true)}>Hold payouts…</button> : null}
            </span>
          ) : undefined}>
            <Facts>
              {/* 2 Dec review: amounts as the driver reads them ("₹3,272"), not raw "3272.00". */}
              <Fact label="Wallet">{formatExact(data.earnings.wallet_balance, data.earnings.currency) ?? data.earnings.wallet_balance}</Fact>
              {data.earnings.month_earned != null ? (
                <>
                  <Fact label="You earned (this month)">{formatExact(data.earnings.month_earned, data.earnings.currency)}</Fact>
                  {/* 8 Dec: the month's platform fee itself, so earned − fee = after fees reads on the tab. */}
                  {data.earnings.month_platform_fee != null ? (
                    <Fact label="Platform fee (this month)">{Number(data.earnings.month_platform_fee) === 0 ? 'No platform fee'
                      : `−${formatExact(data.earnings.month_platform_fee, data.earnings.currency)}`}</Fact>
                  ) : null}
                  <Fact label="After platform fees (this month)">{formatExact(data.earnings.month_after_fees ?? data.earnings.month_earned, data.earnings.currency)}</Fact>
                </>
              ) : <Fact label="This month">{data.earnings.this_month}</Fact>}
              <Fact label="Lifetime fares">{formatExact(data.earnings.lifetime, data.earnings.currency) ?? data.earnings.lifetime}</Fact>
              {data.earnings.plan_words ? <Fact label="Plan">{data.earnings.plan_words}</Fact> : null}
              <Fact label="UPI">
                {data.upi_id ? <Revealable value={data.upi_id} label="UPI handle" target={target} field="upi_id" /> : 'Not set'}
              </Fact>
            </Facts>
            <p className="help">{data.earnings.currency ? `Amounts in ${data.earnings.currency}.` : 'Currency not determined for these amounts.'}</p>
          </Panel>
          <Panel title="Payouts" flush action={<LedgerLink driverId={data.id} />}>
            {(data.withdrawals ?? []).length === 0 ? (
              <Empty title="No payouts asked for yet" />
            ) : (
              <DataTable caption="This driver's latest payouts" rows={data.withdrawals ?? []} columns={payoutColumns} rowKey={(w) => w.id} density="compact" maxHeight={false} />
            )}
          </Panel>
</div>
    ) },
    { key: 'notes', label: 'Notes', content: (
          <Panel title="Internal notes">
            {(data.notes ?? []).length === 0 ? (
              <p className="help m-0">No notes yet.</p>
            ) : (
              <Facts>
                {(data.notes ?? []).map((n) => (
                  <Fact key={n.id} label={`${when(n.created_at)}${n.created_by?.label ? ` · ${n.created_by.label}` : ''}`}>{n.body}</Fact>
                ))}
              </Facts>
            )}
          </Panel>
    ) },
    { key: 'history', label: 'History', content: (
<div className="grid gap-4">
          <Panel title="Status history" flush>
            {(data.status_history ?? []).length === 0 ? (
              <Empty title="No status changes recorded" />
            ) : (
              <DataTable caption="Status history" rows={data.status_history ?? []} columns={auditColumns} rowKey={(r) => r.id} density="compact" maxHeight={false} />
            )}
          </Panel>
          <Panel title="Audit trail" flush>
            {(data.audit_trail ?? []).length === 0 ? (
              <Empty title="No operator has acted on this driver" />
            ) : (
              <DataTable caption="Audit trail" rows={data.audit_trail ?? []} columns={auditColumns} rowKey={(r) => r.id} density="compact" maxHeight={false} />
            )}
          </Panel>
</div>
    ) },
  ];

  return (
    <>
      <p className="ops-record-page__back"><Link href="/ops/drivers">All drivers</Link></p>
      {notice && (
        <div className={notice.kind === 'pending' ? 'ops-confirm mb-5' : 'alert-success mb-5'} role="status">
          <b>{notice.text}</b>
        </div>
      )}
      {/* Only when there is something to decide or explain; the buttons live in the header. */}
      {(data.doc_status === 'rejected' && data.doc_rejection_reason) || suspended || (!data.approved && blockers.length > 0)
        || (data.approval_requests ?? []).some((r) => r.status === 'requested') || rail.length === 0 ? (
          <div className="ops-decide">
            <h2>Decision</h2>
            {data.doc_status === 'rejected' && data.doc_rejection_reason ? (
              <p className="ops-decide__why"><strong className="block">The driver reads:</strong>{data.doc_rejection_reason}</p>
            ) : null}
            {suspended ? (
              <p className="ops-decide__why">
                <strong className="block">{data.suspension?.permanent ? 'Permanently deactivated' : `Suspended: ${data.suspension?.reason_label ?? ''}`}</strong>
                {data.suspension?.note || 'No note.'} {data.suspension?.created_at ? `(${when(data.suspension.created_at)}${data.suspension.created_by?.label ? `, ${data.suspension.created_by.label}` : ''})` : ''}
              </p>
            ) : null}
            {!data.approved && blockers.length > 0 ? (
              <div className="ops-decide__why">
                <strong className="block">Approval is refused until:</strong>
                <ul>{blockers.map((b) => <li key={`${b.code}-${b.message}`}>{b.message}</li>)}</ul>
              </div>
            ) : null}
            {(data.approval_requests ?? []).filter((r) => r.status === 'requested').map((r) => (
              <p key={r.id} className="ops-confirm">Waiting for a checker · {refOf(r) !== '—' ? refOf(r) : 'approval request'} ({words(r.action_key)})</p>
            ))}
            {rail.length === 0 ? (
              <p className="help m-0">You can view this driver but not change them.</p>
            ) : null}
          </div>
        ) : null}
      <div className="ops-record-page ops-record-page--wide">
        <RecordPanel
          label="Driver"
          title={name}
          refId={refOf(data)}
          subtitle={<>
            <Revealable value={data.user.phone_number ?? '—'} label="driver phone" target={target} field="phone_number" compact />
            {data.user.email ? <> · <Revealable value={data.user.email} label="driver email" target={target} field="email" compact /></> : null}
            {data.home_city ? ` · ${data.home_city.name}` : ''}
            {data.compliance?.country ? ` · reviewed against ${data.compliance.country}` : ''}
          </>}
          status={<>
            <Pill tone={kycTone}>{kycLabel}</Pill>
            {approvedCaveats(data).map((c) => <span key={c}> <Pill tone="wait">{c}</Pill></span>)}
            {suspended ? <> <Pill tone="bad">{data.suspension?.permanent ? 'deactivated' : 'suspended'}</Pill></> : null}
            {' '}<Pill tone={data.status === 'online' ? 'good' : 'neutral'}>{words(data.status)}</Pill>
          </>}
          actions={<>
            {rail.map((key) => (
              <button
                key={key} type="button"
                className={`sg-btn sg-btn--sm ${key === 'approve' ? 'sg-btn--primary' : key === 'deactivate' ? 'sg-btn--ghost' : 'sg-btn--secondary'}`}
                disabled={key === 'approve' && blockers.length > 0}
                onClick={() => setAction(key)}
              >{RAIL_LABEL[key]}</button>
            ))}
            {/* Drawn only for finance.read (the link rule): the statement behind the balance. */}
            <LedgerLink driverId={data.id} />
          </>}
          tabs={tabs}
        />
      </div>

      {action && (
        <DriverActionDrawer
          action={action} driverId={data.id} driverName={name} blockers={blockers}
          suspendReasons={data.actions?.suspend_reasons}
          onClose={() => setAction(null)}
          onDone={(text, kind) => done(text, kind)}
        />
      )}
      {review && (
        <DocumentReviewDrawer
          driverId={data.id} doc={review.doc} decision={review.decision}
          onClose={() => setReview(null)}
          onDone={(text) => done(text)}
        />
      )}
      {adding && (
        <AddVehicleDrawer driverId={data.id} country={country} onClose={() => setAdding(false)} onDone={(text) => done(text)} />
      )}
      {holding ? <PayoutHoldDrawer driverId={data.id} driverName={name} onClose={() => setHolding(false)} onDone={(text) => { setHolding(false); done(text, 'pending'); }} /> : null}
      {payoutChange && (
        <PayoutDetailsDrawer driverId={data.id} driverName={name} onClose={() => setPayoutChange(false)} onDone={(text) => done(text, 'pending')} />
      )}
      {vehicleChange && (
        <VehicleDrawer driverId={data.id} vehicle={vehicleChange} onClose={() => setVehicleChange(null)} onDone={(text) => done(text)} />
      )}
    </>
  );
}

function VehicleDrawer({ driverId, vehicle, onClose, onDone }: {
  driverId: number; vehicle: Vehicle; onClose: () => void; onDone: (text: string) => void;
}) {
  const next = vehicle.status === 'active' ? 'inactive' : 'active';
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const plate = vehicle.vehicle_number || 'No plate yet';

  async function submit() {
    setBusy(true); setError(null);
    try {
      await api.post(`/driver/admin/${driverId}/vehicles/${vehicle.id}/status/`, { status: next, note });
      const text = next === 'active' ? `Vehicle ${plate} activated.` : `Vehicle ${plate} deactivated.`;
      setResult(text);
      onDone(text);
    } catch (err) {
      setError(err instanceof ApiError && err.fromServer ? err.message : 'That did not go through. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer
      open
      title={`${next === 'active' ? 'Activate' : 'Deactivate'} vehicle ${plate}`}
      onClose={onClose}
      footer={result ? (
        <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={onClose}>Close</button>
      ) : (
        <>
          <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={onClose} disabled={busy}>Back</button>
          <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => void submit()} disabled={busy}>
            {busy ? 'Working…' : next === 'active' ? 'Activate vehicle' : 'Deactivate vehicle'}
          </button>
        </>
      )}
    >
      <div className="ops-form">
        {result ? <div className="alert-success" role="status"><b>{result}</b></div> : (
          <>
            <div className="ops-confirm">
              <b>{next === 'active' ? 'Activate' : 'Deactivate'} {plate}</b>
              <span>{next === 'active'
                ? 'It becomes the driver’s active vehicle if they have none.'
                : vehicle.is_active_vehicle ? 'This is the active vehicle: the driver cannot accept rides until another is active.' : 'The driver cannot switch to it until it is activated again.'}</span>
            </div>
            <label className="ops-form__label" htmlFor="veh-note">Note (optional)</label>
            <textarea id="veh-note" className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
          </>
        )}
        {error && <div className="alert-error" role="alert">{error}</div>}
      </div>
    </Drawer>
  );
}

// The classes the server knows (VehicleType.type); a US driver has no auto or bike.
const VEHICLE_CLASSES: Record<string, string[]> = {
  IN: ['bike', 'auto', 'hatchback', 'sedan', 'suv'],
  US: ['hatchback', 'sedan', 'suv'],
};

function AddVehicleDrawer({ driverId, country, onClose, onDone }: {
  driverId: number; country: string; onClose: () => void; onDone: (text: string) => void;
}) {
  const classes = VEHICLE_CLASSES[country] ?? VEHICLE_CLASSES.IN;
  const [form, setForm] = useState({ vehicle_type: classes[0], vehicle_number: '', brand: '', model: '', color: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const ready = !busy && form.vehicle_number.trim() !== '' && form.note.trim().length >= 5;

  async function submit() {
    setBusy(true); setError(null);
    try {
      await api.post(`/driver/admin/${driverId}/vehicles/add/`, {
        vehicle_type: form.vehicle_type, vehicle_number: form.vehicle_number.trim(), brand: form.brand.trim(),
        model: form.model.trim(), color: form.color.trim(), note: form.note.trim(),
      });
      const text = `Added ${form.vehicle_number.trim()} as inactive. The driver uploads its papers in the app; activate it after review.`;
      setResult(text);
      onDone(text);
    } catch (err) {
      setError(err instanceof ApiError && err.fromServer ? err.message : 'The vehicle could not be added.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open title="Add a vehicle" onClose={onClose}
      footer={result ? (
        <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={onClose}>Close</button>
      ) : (
        <>
          <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={onClose} disabled={busy}>Back</button>
          <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => void submit()} disabled={!ready}>
            {busy ? 'Adding…' : 'Add vehicle'}
          </button>
        </>
      )}>
      <div className="ops-form">
        {result ? <div className="alert-success" role="status"><b>{result}</b></div> : (
          <>
            <label className="ops-form__label" htmlFor="veh-class">Class</label>
            <select id="veh-class" className="ops-select" value={form.vehicle_type} onChange={set('vehicle_type')}>
              {classes.map((c) => <option key={c} value={c}>{classWord(c)}</option>)}
            </select>
            <label className="ops-form__label" htmlFor="veh-plate">Plate</label>
            <input id="veh-plate" className="input" value={form.vehicle_number} onChange={set('vehicle_number')} autoComplete="off" />
            <label className="ops-form__label" htmlFor="veh-brand">Brand</label>
            <input id="veh-brand" className="input" value={form.brand} onChange={set('brand')} />
            <label className="ops-form__label" htmlFor="veh-model">Model</label>
            <input id="veh-model" className="input" value={form.model} onChange={set('model')} />
            <label className="ops-form__label" htmlFor="veh-colour">Colour</label>
            <input id="veh-colour" className="input" value={form.color} onChange={set('color')} />
            <label className="ops-form__label" htmlFor="veh-add-note">Why you are adding it (at least 5 characters)</label>
            <textarea id="veh-add-note" className="input" rows={3} value={form.note} onChange={set('note')} />
            <p className="help">It is added inactive, beside the current vehicle.</p>
          </>
        )}
        {error && <div className="alert-error" role="alert">{error}</div>}
      </div>
    </Drawer>
  );
}

function PayoutDetailsDrawer({ driverId, driverName: who, onClose, onDone }: {
  driverId: number; driverName: string; onClose: () => void; onDone: (text: string) => void;
}) {
  const [method, setMethod] = useState<'bank' | 'upi'>('bank');
  const [holder, setHolder] = useState('');
  const [account, setAccount] = useState('');
  const [confirm, setConfirm] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upi, setUpi] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const mismatch = method === 'bank' && confirm !== '' && confirm !== account;
  const filled = method === 'bank' ? Boolean(holder.trim() && account.trim() && confirm && ifsc.trim()) && !mismatch : Boolean(upi.trim());
  const ready = !busy && filled && reason.trim().length >= 10;

  async function submit() {
    setBusy(true); setError(null);
    try {
      const body = method === 'bank'
        ? { method, holder_name: holder.trim(), account_number: account.trim(), account_number_confirm: confirm.trim(), ifsc: ifsc.trim().toUpperCase(), reason: reason.trim() }
        : { method, upi_id: upi.trim(), reason: reason.trim() };
      const r = await api.post<{ approval_request: { id: number; ref: string | null; status: string } }>(
        `/driver/admin/${driverId}/payout-details/`, body);
      // The account number is not kept on screen once it has been sent.
      setAccount(''); setConfirm(''); setUpi('');
      const text = `Sent for approval as ${r.approval_request.ref ?? 'an approval request'}. A second person checks it; when approved, payouts pause for 24 hours and the driver is told.`;
      setResult(text);
      onDone(text);
    } catch (err) {
      setError(err instanceof ApiError && err.fromServer ? err.message : 'That did not go through. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Drawer open title={`Change payout details · ${who}`} onClose={onClose}
      footer={result ? (
        <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={onClose}>Close</button>
      ) : (
        <>
          <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={onClose} disabled={busy}>Back</button>
          <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => void submit()} disabled={!ready}>
            {busy ? 'Sending…' : 'Send for approval'}
          </button>
        </>
      )}>
      <div className="ops-form">
        {result ? <div className="ops-confirm" role="status"><b>{result}</b></div> : (
          <>
            <div className="ops-filterset" role="radiogroup" aria-label="Pay to">
              <label><input type="radio" name="payout-method" checked={method === 'bank'} onChange={() => setMethod('bank')} />Bank account</label>
              <label><input type="radio" name="payout-method" checked={method === 'upi'} onChange={() => setMethod('upi')} />UPI ID</label>
            </div>
            {method === 'bank' ? (
              <>
                <label className="ops-form__label" htmlFor="pay-holder">Account holder name</label>
                <input id="pay-holder" className="input" value={holder} onChange={(e) => setHolder(e.target.value)} autoComplete="off" />
                <label className="ops-form__label" htmlFor="pay-account">Account number</label>
                <input id="pay-account" className="input" inputMode="numeric" value={account} onChange={(e) => setAccount(e.target.value)} autoComplete="off" />
                <label className="ops-form__label" htmlFor="pay-confirm">Account number again</label>
                <input id="pay-confirm" className="input" inputMode="numeric" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
                {mismatch ? <p className="alert-error" role="alert">The two account numbers differ.</p> : null}
                <label className="ops-form__label" htmlFor="pay-ifsc">IFSC</label>
                <input id="pay-ifsc" className="input" value={ifsc} onChange={(e) => setIfsc(e.target.value)} autoComplete="off" />
              </>
            ) : (
              <>
                <label className="ops-form__label" htmlFor="pay-upi">UPI ID</label>
                <input id="pay-upi" className="input" placeholder="name@okaxis" value={upi} onChange={(e) => setUpi(e.target.value)} autoComplete="off" />
              </>
            )}
            <label className="ops-form__label" htmlFor="pay-reason">Reason (at least 10 characters, e.g. how the driver asked)</label>
            <textarea id="pay-reason" className="input" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
            <p className="help">A second person approves it. Then payouts pause for 24 hours and the driver is told.</p>
          </>
        )}
        {error && <div className="alert-error" role="alert">{error}</div>}
      </div>
    </Drawer>
  );
}
