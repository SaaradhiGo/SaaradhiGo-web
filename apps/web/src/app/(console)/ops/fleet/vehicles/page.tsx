'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { Column, DataTable, Drawer, Fact, Facts, PageHeader, Panel } from '@/components/console/ui';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { ActionNotice } from '@/components/console/kit/ListBits';
import { DocDateCell, Field, FormDrawer, Loaded } from '@/components/console/fleet/parts';
import {
  APPROVAL_TONE, DOC_KEYS, DOC_LABEL, type FleetOwner, type FleetVehicle, docState, errorText, fuelWord, ownerName, useFleetList,
} from '@/lib/fleet';
import { classWord } from '@/lib/pricingWords';

const worst = (v: FleetVehicle) => DOC_KEYS.map((k) => docState(v.expiries[k])).filter(Boolean)
  .sort((a, b) => a!.days - b!.days)[0] ?? null;

/** Fleet cars, with documents and expiry; each car is approved or rejected on its own. */
export default function FleetVehiclesPage() {
  const access = useAdminAccess();
  const { rows, error, reload } = useFleetList<FleetVehicle>('/fleet/admin/vehicles/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const [sel, setSel] = useState<FleetVehicle | null>(null);
  const [decide, setDecide] = useState<'approved' | 'rejected' | null>(null);
  const [reason, setReason] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const blank = { fleet_owner_id: '', plate: '', vehicle_type: '', make: '', model: '', colour: '', fuel_type: 'petrol', battery_kwh: '', rated_range_km: '',
    insurance_expiry: '', permit_expiry: '', fitness_expiry: '', puc_expiry: '', registration_expiry: '' };
  const [f, setF] = useState(blank);
  const owner = (id: number) => ownerName(owners.rows?.find((o) => o.id === id));
  const manage = can(access, 'fleet.manage');

  async function run(fn: () => Promise<unknown>, done: string, close: () => void) {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      close();
      setNotice(done);
      await reload();
    } catch (e) {
      setProblem(errorText(e, 'That did not go through.'));
    } finally {
      setBusy(false);
    }
  }

  const add = () => {
    const body: Record<string, unknown> = { ...f, fleet_owner_id: Number(f.fleet_owner_id) };
    for (const k of Object.keys(body)) if (body[k] === '') delete body[k];
    return run(() => api.post('/fleet/admin/vehicles/', body), 'Car added, waiting for approval.', () => { setAdding(false); setF(blank); });
  };
  const decideNow = () => sel && decide && run(
    () => api.post(`/fleet/admin/vehicles/${sel.id}/approval/`, { approval_status: decide, reason }),
    decide === 'approved' ? `${sel.plate} approved.` : `${sel.plate} rejected.`,
    () => { setDecide(null); setSel(null); setReason(''); },
  );

  const columns: Column<FleetVehicle>[] = [
    { key: 'plate', label: 'Plate', sortValue: (v) => v.plate, render: (v) => <span className="sg-num">{v.plate}</span> },
    { key: 'car', label: 'Car', render: (v) => [v.make, v.model].filter(Boolean).join(' ') || '—' },
    { key: 'owner', label: 'Owner', render: (v) => owner(v.fleet_owner_id) },
    { key: 'fuel', label: 'Fuel', render: (v) => fuelWord(v.fuel_type) },
    { key: 'ok', label: 'Approval', render: (v) => <StatusChip tone={APPROVAL_TONE[v.approval_status] ?? 'neutral'}>{v.approval_status}</StatusChip> },
    { key: 'docs', label: 'Documents', sortValue: (v) => worst(v)?.days ?? 99999, render: (v) => { const w = worst(v); return w ? <StatusChip tone={w.tone}>{w.word}</StatusChip> : 'None recorded'; } },
    { key: 'status', label: 'Status', render: (v) => v.status },
  ];

  return (
    <>
      <PageHeader title="Fleet vehicles" subtitle="Every car is approved on its own before it can take a shift."
        actions={manage ? <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => setAdding(true)}>Add car</button> : null} />
      <ActionNotice notice={notice ? { text: notice, kind: 'done' } : null} onDismiss={() => setNotice(null)} />
      <Panel flush>
        <Loaded rows={rows} error={error} onRetry={reload} empty={{ title: 'No fleet cars yet', detail: 'Cars appear here once an owner lists them.' }}>
          <DataTable caption="Fleet vehicles" rows={rows ?? []} columns={columns} rowKey={(v) => v.id} onRow={setSel} maxHeight={false}
            defaultSort={{ key: 'docs', dir: 'asc' }} />
        </Loaded>
      </Panel>

      <Drawer open={!!sel && !decide} title={sel ? `${sel.plate}` : 'Car'} onClose={() => setSel(null)}
        footer={sel && manage ? (
          <>
            <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setDecide('rejected')}>Reject</button>
            <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => setDecide('approved')} disabled={sel.approval_status === 'approved'}>Approve</button>
          </>
        ) : undefined}>
        {sel ? (
          <>
            <Facts>
              <Fact label="Car">{[sel.make, sel.model, sel.colour].filter(Boolean).join(' · ') || '—'}</Fact>
              <Fact label="Owner">{owner(sel.fleet_owner_id)}</Fact>
              <Fact label="Class">{sel.vehicle_type ? classWord(sel.vehicle_type) : '—'}</Fact>
              <Fact label="Fuel">{fuelWord(sel.fuel_type)}{sel.battery_kwh ? ` · ${sel.battery_kwh} kWh` : ''}{sel.rated_range_km ? ` · ${sel.rated_range_km} km range` : ''}</Fact>
              <Fact label="Approval"><StatusChip tone={APPROVAL_TONE[sel.approval_status] ?? 'neutral'}>{sel.approval_status}</StatusChip></Fact>
            </Facts>
            <h3 className="mt-4">Documents</h3>
            <Facts>
              {DOC_KEYS.map((k) => <Fact key={k} label={DOC_LABEL[k]}><DocDateCell iso={sel.expiries[k]} /></Fact>)}
            </Facts>
          </>
        ) : null}
      </Drawer>

      <FormDrawer open={!!decide} title={decide === 'rejected' ? 'Reject this car' : 'Approve this car'} submit={decide === 'rejected' ? 'Reject' : 'Approve'}
        busy={busy} error={problem} onClose={() => { setDecide(null); setProblem(null); }} onSubmit={decideNow}>
        <Field id="fv-reason" label="Reason">
          <textarea id="fv-reason" className="input" rows={3} minLength={5} required value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </FormDrawer>

      <FormDrawer open={adding} title="Add car" submit="Add car" busy={busy} error={problem} onClose={() => { setAdding(false); setProblem(null); }} onSubmit={add}>
        <Field id="av-owner" label="Owner">
          <select id="av-owner" className="ops-select" required value={f.fleet_owner_id} onChange={(e) => setF({ ...f, fleet_owner_id: e.target.value })}>
            <option value="">Choose an owner</option>
            {(owners.rows ?? []).map((o) => <option key={o.id} value={o.id}>{ownerName(o)}</option>)}
          </select>
        </Field>
        {([['plate', 'Number plate'], ['vehicle_type', 'Vehicle class'], ['make', 'Make'], ['model', 'Model'], ['colour', 'Colour']] as const).map(([k, label]) => (
          <Field key={k} id={`av-${k}`} label={label}>
            <input id={`av-${k}`} className="input" required={k === 'plate' || k === 'vehicle_type'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </Field>
        ))}
        <Field id="av-fuel" label="Fuel">
          <select id="av-fuel" className="ops-select" value={f.fuel_type} onChange={(e) => setF({ ...f, fuel_type: e.target.value })}>
            {['petrol', 'diesel', 'cng', 'electric'].map((x) => <option key={x} value={x}>{fuelWord(x)}</option>)}
          </select>
        </Field>
        {f.fuel_type === 'electric' ? (
          <>
            <Field id="av-kwh" label="Battery (kWh)"><input id="av-kwh" className="input" inputMode="decimal" value={f.battery_kwh} onChange={(e) => setF({ ...f, battery_kwh: e.target.value })} /></Field>
            <Field id="av-range" label="Rated range (km)"><input id="av-range" className="input" inputMode="numeric" value={f.rated_range_km} onChange={(e) => setF({ ...f, rated_range_km: e.target.value })} /></Field>
          </>
        ) : null}
        {DOC_KEYS.map((k) => (
          <Field key={k} id={`av-${k}`} label={`${DOC_LABEL[k]} valid until`}>
            <input id={`av-${k}`} type="date" className="input" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </Field>
        ))}
      </FormDrawer>
    </>
  );
}
