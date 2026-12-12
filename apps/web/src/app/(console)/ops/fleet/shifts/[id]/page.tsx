'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { can, useAdminAccess, withScope } from '@/lib/adminScope';
import { clock, dayIn, timeZoneFor } from '@/lib/consoleTime';
import { Column, DataTable, Empty, ErrorState, PageHeader, Panel, Skeleton } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { formatMinor, parseMajorToMinor } from '@/lib/trips';
import {
  type FleetOwner, type FleetShiftDetail, type Handover, type HandoverCash, type ShiftTrip, SHIFT_WORD, damageText, errorText, handoverOf, openPhoto, photoWord, shiftTone, useFleetList,
} from '@/lib/fleet';

const km = (n: number | null) => (n === null ? '—' : `${n.toLocaleString('en-IN')} km`);
const pct = (n: number | null) => (n === null ? '—' : `${n}%`);

function Side({ title, at, h, tz, onPhoto }: { title: string; at: string | null; h: Handover | null; tz?: string; onPhoto: (id: number) => void }) {
  return (
    <Panel title={title}>
      {h ? (
        <>
          <dl className="ops-recfacts">
            <div><dt>When</dt><dd>{at ? `${dayIn(at, tz)}, ${clock(at, tz)}` : '—'}</dd></div>
            <div><dt>Odometer</dt><dd className="sg-num">{km(h.odometer_km)}</dd></div>
            <div><dt>Fuel</dt><dd className="sg-num">{pct(h.fuel_percent)}</dd></div>
            <div><dt>Battery</dt><dd className="sg-num">{pct(h.battery_percent)}{h.range_km !== null ? ` · ${h.range_km} km range` : ''}</dd></div>
            <div><dt>Damage</dt><dd>{damageText(h.damage)}</dd></div>
          </dl>
          <h3 className="mt-4">Photos</h3>
          {h.photos.length ? (
            <div className="ops-form__row">
              {h.photos.map((p) => (
                <button key={p.id} type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => onPhoto(p.id)}>
                  {photoWord(p.kind)}{p.damage_ref && p.kind !== 'damage' ? ' (damage)' : ''}
                </button>
              ))}
            </div>
          ) : <p>No photos.</p>}
        </>
      ) : <Empty title="Not recorded yet" />}
    </Panel>
  );
}

const REFUSALS: Record<string, string> = {
  CASH_ALREADY_CONFIRMED: 'The cash for this shift has already been confirmed.',
  CASH_SELF_CONFIRM: 'You cannot confirm cash that you handed over yourself. Someone else must confirm it.',
  CASH_SHORTFALL_IN_REVIEW: 'A shortfall for this shift is already being reviewed, so the cash cannot be changed now.',
  FLEET_NOT_CHECKED_IN: 'The car has not been checked in yet, so there is no cash to confirm.',
  INVALID_AMOUNT: 'Enter a valid amount in rupees, for example 1500 or 0.',
};
const refusal = (e: unknown) => (e instanceof ApiError && REFUSALS[e.code]) || errorText(e, 'The cash could not be confirmed right now.');

/** Whole minor units from what was typed; zero is allowed (nothing handed over). */
function toReceivedMinor(text: string, currency: string): number | null {
  const t = text.replace(/[\s,]/g, '');
  if (/^0+(\.0*)?$/.test(t)) return 0;
  return parseMajorToMinor(t, currency);
}

function CashPanel({ shiftId, cash, canConfirm, tz, onDone }: {
  shiftId: number; cash: HandoverCash; canConfirm: boolean; tz?: string; onDone: (s: FleetShiftDetail) => void;
}) {
  const [text, setText] = useState('');
  const [step, setStep] = useState<'form' | 'sure'>('form');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const m = (n: number | null) => (n === null ? '—' : formatMinor(n, cash.currency));
  const minor = toReceivedMinor(text, cash.currency);
  const received = cash.state === 'received' || cash.state === 'short';

  async function send() {
    if (minor === null) return;
    setBusy(true);
    setProblem(null);
    try {
      onDone(await api.post<FleetShiftDetail>(`/fleet/admin/shifts/${shiftId}/cash/`, { received_minor: minor }));
      setStep('form');
    } catch (e) {
      setProblem(refusal(e));
      setStep('form');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel title="Cash">
      <dl className="ops-recfacts">
        <div><dt>Expected</dt><dd className="sg-num">{m(cash.expected_minor)}</dd></div>
        <div><dt>Driver says handed over</dt><dd className="sg-num">{m(cash.declared_minor)}</dd></div>
        <div><dt>Received</dt><dd className="sg-num">{received ? m(cash.received_minor) : 'Not yet received'}</dd></div>
        <div><dt>Pending shortfall</dt><dd className="sg-num">{m(cash.pending_shortfall_minor ?? 0)}</dd></div>
      </dl>
      {received && cash.received_by ? (
        <p>Received {m(cash.received_minor)} by {cash.received_by}{cash.received_at ? `, ${dayIn(cash.received_at, tz)} ${clock(cash.received_at, tz)}` : ''}</p>
      ) : null}
      {cash.state === 'not_received' && canConfirm ? (
        step === 'form' ? (
          <form className="ops-form" onSubmit={(e) => { e.preventDefault(); if (minor === null) { setProblem(REFUSALS.INVALID_AMOUNT); return; } setProblem(null); setStep('sure'); }}>
            <label className="ops-form__label" htmlFor="cash-amount">Cash received (in rupees)</label>
            <input id="cash-amount" className="input" inputMode="decimal" required value={text} onChange={(e) => setText(e.target.value)} />
            <button type="submit" className="sg-btn sg-btn--primary sg-btn--sm">Confirm cash received</button>
          </form>
        ) : (
          <div className="ops-form">
            <p>Confirm that you received <b className="sg-num">{m(minor)}</b> from the driver? This cannot be changed afterwards.</p>
            <span className="ops-form__row">
              <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => setStep('form')} disabled={busy}>Back</button>
              <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={send} disabled={busy}>{busy ? 'Saving…' : 'Yes, I received it'}</button>
            </span>
          </div>
        )
      ) : null}
      {problem ? <p className="alert-error" role="alert">{problem}</p> : null}
    </Panel>
  );
}

const PAYMENT_WORD: Record<string, string> = { cash: 'Cash', card: 'Card', upi: 'UPI', wallet: 'Wallet' };

function TripsPanel({ trips, tz, currency }: { trips: ShiftTrip[]; tz?: string; currency: string }) {
  const columns: Column<ShiftTrip>[] = [
    { key: 'ref', label: 'Trip', render: (t) => <PageLink page="trips" href={`/ops/trips/${t.ref.replace(/\D+/g, '')}`}>{t.ref}</PageLink> },
    { key: 'status', label: 'Status', render: (t) => t.status.replace(/_/g, ' ') },
    { key: 'pay', label: 'Payment', render: (t) => PAYMENT_WORD[t.payment_method] ?? t.payment_method },
    { key: 'fare', label: 'Fare', num: true, render: (t) => formatMinor(t.fare_minor, currency) },
    { key: 'at', label: 'Completed', render: (t) => (t.completed_at ? `${dayIn(t.completed_at, tz)}, ${clock(t.completed_at, tz)}` : '—') },
  ];
  return (
    <Panel title="Trips" flush>
      {trips.length ? <DataTable caption="Trips on this shift" rows={trips} columns={columns} rowKey={(t) => t.ref} maxHeight={false} /> : <Empty title="No trips on this shift" />}
    </Panel>
  );
}

/** One shift's handover record: check-out and check-in side by side, the cash, and the trips driven. */
export default function FleetShiftPage() {
  const id = Number(useParams<{ id: string }>().id);
  const access = useAdminAccess();
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const [shift, setShift] = useState<FleetShiftDetail | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setShift(await api.get<FleetShiftDetail>(withScope(`/fleet/admin/shifts/${id}/`)));
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setShift(null);
      else setError(errorText(e, 'This could not be loaded.'));
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const tz = timeZoneFor(owners.rows?.find((o) => o.id === shift?.fleet_owner?.id)?.country);
  const out = shift ? handoverOf(shift, 'out') : null;
  const back = shift ? handoverOf(shift, 'in') : null;
  const driven = out?.odometer_km != null && back?.odometer_km != null ? back.odometer_km - out.odometer_km : null;
  const photo = (p: number) => { setProblem(null); openPhoto(p).catch((e) => setProblem(errorText(e, 'The photo cannot be opened right now.'))); };

  return (
    <>
      <PageHeader title="Handover record" subtitle={<Link href="/ops/fleet/shifts">All shifts</Link>} />
      {error ? <ErrorState title="This could not be loaded" detail={error} onRetry={load} /> : shift === undefined ? <Skeleton kind="row" count={5} /> : shift ? (
        <>
          <p className="ops-form__row">
            <span className="sg-num">{shift.plate}</span>
            <span>{shift.driver ? <PageLink page="drivers" href={`/ops/drivers/${shift.driver.id}`}>{`${shift.driver.name || shift.driver.ref} (${shift.driver.ref})`}</PageLink> : 'Driver'}</span>
            <span>{shift.fleet_owner?.name ?? ''}</span>
            <StatusChip tone={shiftTone(shift.status)}>{SHIFT_WORD[shift.status] ?? shift.status}</StatusChip>
            {driven !== null ? <span className="sg-num">{km(driven)} driven</span> : null}
          </p>
          {shift.close_reason ? <p>Closed by ops: {shift.close_reason}</p> : null}
          {problem ? <p className="alert-error" role="alert">{problem}</p> : null}
          <div className="ops-grid-2">
            <Side title="Check-out" at={shift.checked_out_at} h={out} tz={tz} onPhoto={photo} />
            <Side title="Check-in" at={shift.checked_in_at} h={back} tz={tz} onPhoto={photo} />
          </div>
          {back?.cash && back.cash.state !== 'none' ? (
            <CashPanel shiftId={shift.id} cash={back.cash} canConfirm={can(access, 'fleet.cash_confirm')} tz={tz} onDone={setShift} />
          ) : null}
          <TripsPanel trips={shift.trips ?? []} tz={tz} currency={back?.currency ?? out?.currency ?? 'INR'} />
        </>
      ) : <Empty title="Shift not found" detail="It may belong to a market you cannot see." />}
    </>
  );
}
