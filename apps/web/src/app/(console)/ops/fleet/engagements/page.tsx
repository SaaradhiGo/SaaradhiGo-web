'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { ActionNotice } from '@/components/console/kit/ListBits';
import { docDate } from '@/lib/area/format';
import { Field, FormDrawer, Loaded } from '@/components/console/fleet/parts';
import { type FleetEngagement, type FleetOwner, type FleetShift, driverLabel, driverMap, errorText, ownerName, useFleetList } from '@/lib/fleet';

const TYPE_WORD: Record<string, string> = { employee: 'Employee', contractor: 'Contractor', renter: 'Renter' };

/** Which driver works for which owner, on what footing; ending one needs a reason. */
export default function FleetEngagementsPage() {
  const access = useAdminAccess();
  const { rows, error, reload } = useFleetList<FleetEngagement>('/fleet/admin/engagements/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const drivers = driverMap(useFleetList<FleetShift>('/fleet/admin/shifts/').rows);
  const [ending, setEnding] = useState<FleetEngagement | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const manage = can(access, 'fleet.manage');

  async function end() {
    if (!ending) return;
    setBusy(true);
    setProblem(null);
    try {
      await api.post(`/fleet/admin/engagements/${ending.id}/end/`, { reason });
      setNotice(`Engagement ${ending.id} ended.`);
      setEnding(null);
      setReason('');
      await reload();
    } catch (e) {
      setProblem(errorText(e, 'The engagement could not be ended.'));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<FleetEngagement>[] = [
    { key: 'driver', label: 'Driver', render: (e) => <PageLink page="drivers" href={`/ops/drivers/${e.driver_id}`}>{driverLabel(e.driver_id, drivers)}</PageLink> },
    { key: 'owner', label: 'Owner', render: (e) => <Link href={`/ops/fleet/owners/${e.fleet_owner_id}`}>{ownerName(owners.rows?.find((o) => o.id === e.fleet_owner_id))}</Link> },
    { key: 'type', label: 'Type', render: (e) => TYPE_WORD[e.type] ?? e.type },
    { key: 'status', label: 'Status', render: (e) => <StatusChip tone={e.status === 'active' ? 'good' : 'neutral'}>{e.status}</StatusChip> },
    { key: 'from', label: 'Starts', sortValue: (e) => e.starts_on, render: (e) => docDate(e.starts_on) },
    { key: 'to', label: 'Ends', render: (e) => (e.ends_on ? docDate(e.ends_on) : 'Open') },
    ...(manage ? [{ key: 'act', label: '', render: (e: FleetEngagement) => (e.status === 'active'
      ? <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setEnding(e)}>End</button> : null) }] : []),
  ];

  return (
    <>
      <PageHeader title="Engagements" subtitle="A driver working for a fleet owner, as an employee, contractor or renter." />
      <ActionNotice notice={notice ? { text: notice, kind: 'done' } : null} onDismiss={() => setNotice(null)} />
      <Panel flush>
        <Loaded rows={rows} error={error} onRetry={reload} empty={{ title: 'No engagements yet', detail: 'They are created when a driver is taken on by a fleet owner.' }}>
          <DataTable caption="Engagements" rows={rows ?? []} columns={columns} rowKey={(e) => e.id} maxHeight={false} />
        </Loaded>
      </Panel>
      <FormDrawer open={!!ending} title="End this engagement" submit="End engagement" busy={busy} error={problem}
        onClose={() => { setEnding(null); setProblem(null); }} onSubmit={end}>
        <Field id="fe-reason" label="Reason">
          <textarea id="fe-reason" className="input" rows={3} minLength={5} required value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </FormDrawer>
    </>
  );
}
