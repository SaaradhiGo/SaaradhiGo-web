'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Column, DataTable, Empty, Fact, Facts, PageHeader, Panel } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { Loaded } from '@/components/console/fleet/parts';
import { formatMinor } from '@/lib/trips';
import {
  APPROVAL_TONE, type FleetEngagement, type FleetOwner, type FleetShift, type FleetShortfall, type FleetVehicle, driverLabel, driverMap, fuelWord, ownerName, useFleetList,
} from '@/lib/fleet';

/** One owner: the facts, their cars, their drivers' engagements and any cash shortfalls. */
export default function FleetOwnerPage() {
  const id = Number(useParams<{ id: string }>().id);
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const vehicles = useFleetList<FleetVehicle>('/fleet/admin/vehicles/');
  const engagements = useFleetList<FleetEngagement>('/fleet/admin/engagements/');
  const shortfalls = useFleetList<FleetShortfall>('/fleet/admin/shortfalls/');
  const drivers = driverMap(useFleetList<FleetShift>('/fleet/admin/shifts/').rows);
  const owner = owners.rows?.find((o) => o.id === id);
  const cars = (vehicles.rows ?? []).filter((v) => v.fleet_owner_id === id);
  const eng = (engagements.rows ?? []).filter((e) => e.fleet_owner_id === id);
  const short = (shortfalls.rows ?? []).filter((s) => s.fleet_owner_id === id);

  const carCols: Column<FleetVehicle>[] = [
    { key: 'plate', label: 'Plate', render: (v) => <span className="sg-num">{v.plate}</span> },
    { key: 'car', label: 'Car', render: (v) => [v.make, v.model].filter(Boolean).join(' ') || '—' },
    { key: 'fuel', label: 'Fuel', render: (v) => fuelWord(v.fuel_type) },
    { key: 'ok', label: 'Approval', render: (v) => <StatusChip tone={APPROVAL_TONE[v.approval_status] ?? 'neutral'}>{v.approval_status}</StatusChip> },
  ];
  const engCols: Column<FleetEngagement>[] = [
    { key: 'driver', label: 'Driver', render: (e) => <PageLink page="drivers" href={`/ops/drivers/${e.driver_id}`}>{driverLabel(e.driver_id, drivers)}</PageLink> },
    { key: 'type', label: 'Type', render: (e) => e.type },
    { key: 'status', label: 'Status', render: (e) => e.status },
  ];
  const shortCols: Column<FleetShortfall>[] = [
    { key: 'shift', label: 'Shift', render: (s) => <Link href={`/ops/fleet/shifts/${s.shift_id}`}>Handover record</Link> },
    { key: 'amount', label: 'Short by', num: true, render: (s) => formatMinor(s.amount_minor, s.currency) },
    { key: 'status', label: 'Status', render: (s) => s.status },
  ];

  return (
    <>
      <PageHeader title={owner ? ownerName(owner) : 'Fleet owner'} subtitle={<Link href="/ops/fleet">All owners</Link>} />
      <Loaded rows={owners.rows} error={owners.error} onRetry={owners.reload} empty={{ title: 'No fleet owners yet' }}>
        {owner ? (
          <Panel title="Profile">
            <Facts>
              <Fact label="Legal name">{owner.legal_name}</Fact>
              <Fact label="Kind">{owner.kind === 'saaradhigo' ? 'SaaradhiGo' : 'Partner'}</Fact>
              <Fact label="Country">{owner.country}</Fact>
              <Fact label="Status">{owner.status}</Fact>
              <Fact label="Home area">{owner.home_node ?? '—'}</Fact>
              <Fact label="Overdue alert">{owner.overdue_alert_minutes} min</Fact>
              <Fact label="Cash window">{owner.cash_window_hours} h</Fact>
            </Facts>
          </Panel>
        ) : <Empty title="Owner not found" detail="It may belong to a market you cannot see." />}
      </Loaded>
      <Panel title={`Cars (${cars.length})`} flush>
        {cars.length ? <DataTable caption="Cars" rows={cars} columns={carCols} rowKey={(v) => v.id} maxHeight={false} /> : <Empty title="No cars yet" />}
      </Panel>
      <Panel title={`Engagements (${eng.length})`} flush>
        {eng.length ? <DataTable caption="Engagements" rows={eng} columns={engCols} rowKey={(e) => e.id} maxHeight={false} /> : <Empty title="No drivers engaged" />}
      </Panel>
      <Panel title={`Cash shortfalls (${short.length})`} flush>
        {short.length ? <DataTable caption="Cash shortfalls" rows={short} columns={shortCols} rowKey={(s) => s.id} maxHeight={false} /> : <Empty title="No shortfalls" />}
      </Panel>
    </>
  );
}
