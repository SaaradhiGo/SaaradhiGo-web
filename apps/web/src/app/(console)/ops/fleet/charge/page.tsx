'use client';

import Link from 'next/link';
import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { dayIn, timeZoneFor } from '@/lib/consoleTime';
import { Loaded } from '@/components/console/fleet/parts';
import { type FleetOwner, type FleetShift, handoverOf, useFleetList } from '@/lib/fleet';

const LOW = 20;
const pct = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${n}%`);

/** Battery at hand-out and hand-back for electric cars, so a car sent out low or returned flat shows. */
export default function FleetChargePage() {
  const shifts = useFleetList<FleetShift>('/fleet/admin/shifts/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const rows = (shifts.rows ?? []).filter((s) => s.vehicle?.fuel_type === 'electric'
    && (handoverOf(s, 'out')?.battery_percent != null || handoverOf(s, 'in')?.battery_percent != null));
  const usedOf = (s: FleetShift) => {
    const a = handoverOf(s, 'out')?.battery_percent; const b = handoverOf(s, 'in')?.battery_percent;
    return a != null && b != null ? a - b : null;
  };

  const columns: Column<FleetShift>[] = [
    { key: 'day', label: 'Day', sortValue: (s) => s.planned_start, render: (s) => dayIn(s.planned_start, timeZoneFor(owners.rows?.find((o) => o.id === s.fleet_owner?.id)?.country)) },
    { key: 'car', label: 'Car', render: (s) => <Link href={`/ops/fleet/shifts/${s.id}`}><span className="sg-num">{s.plate}</span></Link> },
    { key: 'driver', label: 'Driver', render: (s) => s.driver?.name || s.driver?.ref || 'Driver' },
    { key: 'out', label: 'Battery out', num: true, render: (s) => pct(handoverOf(s, 'out')?.battery_percent) },
    { key: 'in', label: 'Battery back', num: true, render: (s) => { const b = handoverOf(s, 'in')?.battery_percent; return <>{pct(b)} {b != null && b < LOW ? <StatusChip tone="caution">Returned low</StatusChip> : null}</>; } },
    { key: 'used', label: 'Used', num: true, sortValue: (s) => usedOf(s), render: (s) => (usedOf(s) === null ? '—' : `${usedOf(s)} points`) },
    { key: 'range', label: 'Range at hand-out', num: true, render: (s) => { const r = handoverOf(s, 'out')?.range_km; return r == null ? '—' : `${r} km`; } },
  ];

  return (
    <>
      <PageHeader title="Charge" subtitle={`Battery at each hand-over for electric cars. Under ${LOW}% on return is flagged.`} />
      <Panel flush>
        <Loaded rows={shifts.rows ? rows : null} error={shifts.error} onRetry={shifts.reload} empty={{ title: 'No electric car handovers yet', detail: 'Battery readings appear after an electric car is checked out.' }}>
          <DataTable caption="Battery at handovers" rows={rows} columns={columns} rowKey={(s) => s.id} maxHeight={false} defaultSort={{ key: 'day', dir: 'desc' }} />
        </Loaded>
      </Panel>
    </>
  );
}
