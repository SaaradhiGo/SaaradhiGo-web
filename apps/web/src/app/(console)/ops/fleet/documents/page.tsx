'use client';

import Link from 'next/link';
import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { docDate } from '@/lib/area/format';
import { Loaded } from '@/components/console/fleet/parts';
import { DOC_KEYS, DOC_LABEL, type FleetOwner, type FleetVehicle, docState, ownerName, useFleetList } from '@/lib/fleet';

type Row = { key: string; doc: string; plate: string; vehicleId: number; ownerId: number; date: string };

/** Every car document with a date, soonest first. Red when expired or within 7 days; amber within 30. */
export default function FleetDocumentsPage() {
  const { rows, error, reload } = useFleetList<FleetVehicle>('/fleet/admin/vehicles/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const board: Row[] = (rows ?? []).flatMap((v) => DOC_KEYS.flatMap((k) => (v.expiries[k]
    ? [{ key: `${v.id}-${k}`, doc: DOC_LABEL[k], plate: v.plate, vehicleId: v.id, ownerId: v.fleet_owner_id, date: v.expiries[k] as string }] : [])))
    .sort((a, b) => a.date.localeCompare(b.date));

  const columns: Column<Row>[] = [
    { key: 'date', label: 'Expires', sortValue: (r) => r.date, render: (r) => <span className="sg-num">{docDate(r.date)}</span> },
    { key: 'state', label: 'State', render: (r) => { const s = docState(r.date); return s ? <StatusChip tone={s.tone}>{s.word}</StatusChip> : null; } },
    { key: 'doc', label: 'Document', render: (r) => r.doc },
    { key: 'plate', label: 'Car', render: (r) => <Link href="/ops/fleet/vehicles"><span className="sg-num">{r.plate}</span></Link> },
    { key: 'owner', label: 'Owner', render: (r) => <Link href={`/ops/fleet/owners/${r.ownerId}`}>{ownerName(owners.rows?.find((o) => o.id === r.ownerId))}</Link> },
  ];

  return (
    <>
      <PageHeader title="Document expiry" subtitle="Insurance, permit, fitness, PUC and registration for every fleet car." />
      <Panel flush>
        <Loaded rows={rows && board} error={error} onRetry={reload} empty={{ title: 'No document dates recorded', detail: 'Add the dates when you add a car.' }}>
          <DataTable caption="Document expiry" rows={board} columns={columns} rowKey={(r) => r.key} maxHeight={false} defaultSort={{ key: 'date', dir: 'asc' }} />
        </Loaded>
      </Panel>
    </>
  );
}
