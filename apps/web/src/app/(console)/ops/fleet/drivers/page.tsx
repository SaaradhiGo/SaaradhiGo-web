'use client';

import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { DocDateCell, Loaded } from '@/components/console/fleet/parts';
import { type FleetDriver, type FleetOwner, ownerName, useFleetList } from '@/lib/fleet';
import { useApiImage } from '@/lib/useApiImage';

const TYPE_WORD: Record<string, string> = { contractor: 'Contractor', employee: 'Employee', lease: 'Lease', rental: 'Rental' };
const word = (s: string | null) => (s ? (TYPE_WORD[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ')) : '—');
const docTone = (s: string) => (s === 'approved' || s === 'valid' || s === 'verified' ? 'good' : s === 'rejected' || s === 'expired' ? 'critical' : 'caution');

/** The driver's photo, fetched through the console session (24 Dec: never a storage link); a dash without one. */
function Face({ src }: { src: string | null }) {
  const url = useApiImage(src, 'staff');
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" width={32} height={32} style={{ borderRadius: '50%', objectFit: 'cover' }} /> : <span aria-hidden="true">—</span>;
}

/** The drivers who drive this fleet's cars: who they are, their engagement, and whether their papers are in order. */
export default function FleetDriversPage() {
  const { rows, error, reload } = useFleetList<FleetDriver>('/fleet/admin/drivers/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const columns: Column<FleetDriver>[] = [
    { key: 'photo', label: '', render: (d) => <Face src={d.photo_url} /> },
    { key: 'name', label: 'Driver', sortValue: (d) => d.name, render: (d) => <PageLink page="drivers" href={`/ops/drivers/${d.id}`}>{d.name || d.ref}</PageLink> },
    { key: 'ref', label: 'Reference', render: (d) => <span className="sg-num">{d.ref}</span> },
    { key: 'owner', label: 'Fleet owner', render: (d) => ownerName(owners.rows?.find((o) => o.id === d.fleet_owner_id)) },
    { key: 'type', label: 'Engagement', render: (d) => word(d.engagement_type) },
    { key: 'estatus', label: 'Engagement status', render: (d) => (d.engagement_status ? <StatusChip tone={d.engagement_status === 'active' ? 'good' : 'neutral'}>{word(d.engagement_status)}</StatusChip> : '—') },
    { key: 'docs', label: 'Documents', render: (d) => <StatusChip tone={docTone(d.documents.status)}>{word(d.documents.status)}</StatusChip> },
    { key: 'lic', label: 'Licence expiry', render: (d) => <DocDateCell iso={d.documents.licence_expiry} /> },
  ];
  return (
    <>
      <PageHeader title="Fleet drivers" subtitle="Drivers on a fleet engagement." />
      <Panel flush>
        <Loaded rows={rows} error={error} onRetry={reload} empty={{ title: 'No fleet drivers yet' }}>
          <DataTable caption="Fleet drivers" rows={rows ?? []} columns={columns} rowKey={(d) => d.id} maxHeight={false} />
        </Loaded>
      </Panel>
    </>
  );
}
