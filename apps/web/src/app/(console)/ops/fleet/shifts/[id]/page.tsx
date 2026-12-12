'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { clock, dayIn, timeZoneFor } from '@/lib/consoleTime';
import { Empty, PageHeader, Panel } from '@/components/console/ui';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { Loaded } from '@/components/console/fleet/parts';
import { formatMinor } from '@/lib/trips';
import {
  type FleetOwner, type FleetShift, type Handover, SHIFT_WORD, damageText, errorText, handoverOf, openPhoto, shiftTone, useFleetList,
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
            <div><dt>Cash expected</dt><dd className="sg-num">{h.cash_expected_minor === null ? '—' : formatMinor(h.cash_expected_minor, h.currency)}</dd></div>
            <div><dt>Cash handed over</dt><dd className="sg-num">{h.cash_handed_minor === null ? '—' : formatMinor(h.cash_handed_minor, h.currency)}</dd></div>
          </dl>
          <h3 className="mt-4">Photos</h3>
          {h.photos.length ? (
            <div className="ops-form__row">
              {h.photos.map((p) => (
                <button key={p.id} type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => onPhoto(p.id)}>
                  {p.kind}{p.damage_ref && p.kind !== 'damage' ? ' (damage)' : ''}
                </button>
              ))}
            </div>
          ) : <p>No photos.</p>}
        </>
      ) : <Empty title="Not recorded yet" />}
    </Panel>
  );
}

/** One shift's handover record: check-out and check-in side by side. */
export default function FleetShiftPage() {
  const id = Number(useParams<{ id: string }>().id);
  const shifts = useFleetList<FleetShift>('/fleet/admin/shifts/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const [problem, setProblem] = useState<string | null>(null);
  const shift = shifts.rows?.find((s) => s.id === id);
  const tz = timeZoneFor(owners.rows?.find((o) => o.id === shift?.fleet_owner?.id)?.country);
  const out = shift ? handoverOf(shift, 'out') : null;
  const back = shift ? handoverOf(shift, 'in') : null;
  const driven = out?.odometer_km != null && back?.odometer_km != null ? back.odometer_km - out.odometer_km : null;

  return (
    <>
      <PageHeader title="Handover record" subtitle={<Link href="/ops/fleet/shifts">All shifts</Link>} />
      <Loaded rows={shifts.rows} error={shifts.error} onRetry={shifts.reload} empty={{ title: 'No shifts yet' }}>
        {shift ? (
          <>
            <p className="ops-form__row">
              <span className="sg-num">{shift.plate}</span>
              <span>{shift.driver ? `${shift.driver.name || shift.driver.ref} (${shift.driver.ref})` : 'Driver'}</span>
              <span>{shift.fleet_owner?.name ?? ''}</span>
              <StatusChip tone={shiftTone(shift.status)}>{SHIFT_WORD[shift.status] ?? shift.status}</StatusChip>
              {driven !== null ? <span className="sg-num">{km(driven)} driven</span> : null}
            </p>
            {shift.close_reason ? <p>Closed by ops: {shift.close_reason}</p> : null}
            {problem ? <p className="alert-error" role="alert">{problem}</p> : null}
            <div className="ops-grid-2">
              <Side title="Check-out" at={shift.checked_out_at} h={out} tz={tz} onPhoto={(p) => { setProblem(null); openPhoto(p).catch((e) => setProblem(errorText(e, 'The photo cannot be opened right now.'))); }} />
              <Side title="Check-in" at={shift.checked_in_at} h={back} tz={tz} onPhoto={(p) => { setProblem(null); openPhoto(p).catch((e) => setProblem(errorText(e, 'The photo cannot be opened right now.'))); }} />
            </div>
          </>
        ) : <Empty title="Shift not found" detail="It may belong to a market you cannot see." />}
      </Loaded>
    </>
  );
}
