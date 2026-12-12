'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { clock, timeZoneFor } from '@/lib/consoleTime';
import { localToday } from '@/lib/kycReview';
import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { docDate } from '@/lib/area/format';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { ActionNotice } from '@/components/console/kit/ListBits';
import { Field, FormDrawer, Loaded } from '@/components/console/fleet/parts';
import { formatMinor } from '@/lib/trips';
import {
  type FleetEngagement, type FleetOwner, type FleetShift, type FleetVehicle, SHIFT_WORD, driverLabel, driverMap, errorText, handoverOf, ownerName,
  shiftDay, shiftTone, useFleetList,
} from '@/lib/fleet';

type Dialog = { kind: 'plan' } | { kind: 'close'; shift: FleetShift } | { kind: 'cash'; shift: FleetShift } | null;
const toMinor = (v: string) => Math.round(Number(v) * 100);

function ShiftsPage() {
  const access = useAdminAccess();
  const router = useRouter();
  const day = useSearchParams().get('day') || localToday();
  const shifts = useFleetList<FleetShift>('/fleet/admin/shifts/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const vehicles = useFleetList<FleetVehicle>('/fleet/admin/vehicles/');
  const engagements = useFleetList<FleetEngagement>('/fleet/admin/engagements/');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [f, setF] = useState({ engagement_id: '', vehicle_id: '', start: '', end: '', odometer_km: '', level: '', reason: '', cash: '' });
  const manage = can(access, 'fleet.manage');
  const countryOf = (s: FleetShift) => owners.rows?.find((o) => o.id === s.fleet_owner?.id)?.country;
  const rows = (shifts.rows ?? []).filter((s) => shiftDay(s.planned_start, countryOf(s)) === day);
  const zone = (s: FleetShift) => timeZoneFor(countryOf(s));

  const close = () => { setDialog(null); setProblem(null); };
  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      setNotice(done);
      close();
      await shifts.reload();
    } catch (e) {
      setProblem(errorText(e, 'That did not go through.'));
    } finally {
      setBusy(false);
    }
  }
  const submit = () => {
    if (!dialog) return;
    if (dialog.kind === 'plan') {
      return run(() => api.post('/fleet/admin/shifts/', {
        engagement_id: Number(f.engagement_id), vehicle_id: Number(f.vehicle_id),
        planned_start: new Date(f.start).toISOString(), planned_end: new Date(f.end).toISOString(),
      }), 'Shift planned.');
    }
    if (dialog.kind === 'close') {
      const electric = dialog.shift.vehicle?.fuel_type === 'electric';
      return run(() => api.post(`/fleet/admin/shifts/${dialog.shift.id}/close/`, {
        odometer_km: Number(f.odometer_km), [electric ? 'battery_percent' : 'fuel_percent']: Number(f.level), reason: f.reason,
        ...(f.cash ? { cash_expected_minor: toMinor(f.cash) } : {}),
      }), `Shift ${dialog.shift.id} closed.`);
    }
    return run(() => api.post(`/fleet/admin/shifts/${dialog.shift.id}/cash/`, { amount_minor: toMinor(f.cash) }), 'Cash recorded.');
  };

  const columns: Column<FleetShift>[] = [
    { key: 'time', label: 'Planned', sortValue: (s) => s.planned_start, render: (s) => `${clock(s.planned_start, zone(s))} to ${clock(s.planned_end, zone(s))}` },
    { key: 'driver', label: 'Driver', render: (s) => (s.driver ? <PageLink page="drivers" href={`/ops/drivers/${s.driver.id}`}>{s.driver.name || s.driver.ref} <span className="ops-ref sg-num">{s.driver.ref}</span></PageLink> : 'Driver') },
    { key: 'car', label: 'Car', render: (s) => <>{<span className="sg-num">{s.plate}</span>} {[s.vehicle?.make, s.vehicle?.model].filter(Boolean).join(' ')}</> },
    { key: 'owner', label: 'Owner', render: (s) => s.fleet_owner?.name ?? '—' },
    { key: 'status', label: 'Status', render: (s) => <StatusChip tone={shiftTone(s.status)}>{SHIFT_WORD[s.status] ?? s.status}</StatusChip> },
    { key: 'cash', label: 'Cash', num: true, render: (s) => { const h = handoverOf(s, 'in'); return h ? `${formatMinor(h.cash_handed_minor ?? 0, h.currency)} of ${formatMinor(h.cash_expected_minor ?? 0, h.currency)}` : '—'; } },
    { key: 'act', label: '', render: (s) => (
      <span className="ops-form__row">
        <Link href={`/ops/fleet/shifts/${s.id}`}>Handover</Link>
        {manage && s.status === 'active' ? <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setDialog({ kind: 'close', shift: s })}>Close</button> : null}
        {manage && handoverOf(s, 'in') ? <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setDialog({ kind: 'cash', shift: s })}>Record cash</button> : null}
      </span>
    ) },
  ];

  return (
    <>
      <PageHeader title="Shifts" subtitle="Who has which car on the chosen day."
        actions={manage ? <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => setDialog({ kind: 'plan' })}>Plan a shift</button> : null} />
      <div className="ops-form__row mb-4">
        <label className="ops-form__label" htmlFor="shift-day">Day</label>
        <input id="shift-day" type="date" className="input" style={{ width: 'auto' }} value={day} onChange={(e) => e.target.value && router.replace(`/ops/fleet/shifts?day=${e.target.value}`)} />
      </div>
      <ActionNotice notice={notice ? { text: notice, kind: 'done' } : null} onDismiss={() => setNotice(null)} />
      <Panel flush>
        <Loaded rows={shifts.rows ? rows : null} error={shifts.error} onRetry={shifts.reload} empty={{ title: 'No shifts on this day', detail: 'Pick another day, or plan a shift.' }}>
          <DataTable caption="Shifts" rows={rows} columns={columns} rowKey={(s) => s.id} maxHeight={false} />
        </Loaded>
      </Panel>

      <FormDrawer open={dialog?.kind === 'plan'} title="Plan a shift" submit="Plan shift" busy={busy} error={problem} onClose={close} onSubmit={submit}>
        <Field id="ps-eng" label="Driver engagement">
          <select id="ps-eng" className="ops-select" required value={f.engagement_id} onChange={(e) => setF({ ...f, engagement_id: e.target.value })}>
            <option value="">Choose a driver</option>
            {(engagements.rows ?? []).filter((e) => e.status === 'active').map((e) => <option key={e.id} value={e.id}>{driverLabel(e.driver_id, driverMap(shifts.rows))}, {ownerName(owners.rows?.find((o) => o.id === e.fleet_owner_id))}, from {docDate(e.starts_on)}</option>)}
          </select>
        </Field>
        <Field id="ps-car" label="Car">
          <select id="ps-car" className="ops-select" required value={f.vehicle_id} onChange={(e) => setF({ ...f, vehicle_id: e.target.value })}>
            <option value="">Choose a car</option>
            {(vehicles.rows ?? []).filter((v) => v.approval_status === 'approved').map((v) => <option key={v.id} value={v.id}>{v.plate} {v.make} {v.model}</option>)}
          </select>
        </Field>
        <Field id="ps-start" label="Starts"><input id="ps-start" type="datetime-local" className="input" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field id="ps-end" label="Ends"><input id="ps-end" type="datetime-local" className="input" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
      </FormDrawer>

      <FormDrawer open={dialog?.kind === 'close'} title="Close this shift" submit="Close shift" busy={busy} error={problem} onClose={close} onSubmit={submit}>
        <Field id="cs-odo" label="Odometer (km)"><input id="cs-odo" className="input" inputMode="numeric" required value={f.odometer_km} onChange={(e) => setF({ ...f, odometer_km: e.target.value })} /></Field>
        <Field id="cs-level" label={dialog?.kind === 'close' && dialog.shift.vehicle?.fuel_type === 'electric' ? 'Battery (%)' : 'Fuel (%)'}>
          <input id="cs-level" className="input" inputMode="numeric" required value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })} />
        </Field>
        <Field id="cs-cash" label="Cash expected (optional)"><input id="cs-cash" className="input" inputMode="decimal" value={f.cash} onChange={(e) => setF({ ...f, cash: e.target.value })} /></Field>
        <Field id="cs-reason" label="Reason"><textarea id="cs-reason" className="input" rows={3} minLength={5} required value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field>
      </FormDrawer>

      <FormDrawer open={dialog?.kind === 'cash'} title="Record cash handed over" submit="Record cash" busy={busy} error={problem} onClose={close} onSubmit={submit}>
        <Field id="rc-amt" label="Amount received"><input id="rc-amt" className="input" inputMode="decimal" required value={f.cash} onChange={(e) => setF({ ...f, cash: e.target.value })} /></Field>
      </FormDrawer>
    </>
  );
}

export default function FleetShiftsPage() {
  return <Suspense fallback={null}><ShiftsPage /></Suspense>;
}
