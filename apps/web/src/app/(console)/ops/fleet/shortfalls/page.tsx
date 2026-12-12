'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { Column, DataTable, Filters, PageHeader, Panel } from '@/components/console/ui';
import { PageLink } from '@/components/console/PageLink';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { ActionNotice } from '@/components/console/kit/ListBits';
import { Field, FormDrawer, Loaded } from '@/components/console/fleet/parts';
import { formatMinor } from '@/lib/trips';
import { type FleetOwner, type FleetShortfall, errorText, ownerName, useFleetList } from '@/lib/fleet';

type View = 'pending' | 'decided';
type Decision = { row: FleetShortfall; decision: 'confirm' | 'waive' } | null;

/** Cash a driver did not hand over. Deciding it asks a second person to approve, in Approvals. */
export default function FleetShortfallsPage() {
  const access = useAdminAccess();
  const { rows, error, reload } = useFleetList<FleetShortfall>('/fleet/admin/shortfalls/');
  const owners = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const [view, setView] = useState<View>('pending');
  const [dec, setDec] = useState<Decision>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  const manage = can(access, 'fleet.manage');
  const shown = (rows ?? []).filter((s) => (view === 'pending') === (s.status === 'pending'));

  async function decide() {
    if (!dec) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await api.post<{ approval_request: { id: number } }>(`/fleet/admin/shortfalls/${dec.row.id}/decide/`, { decision: dec.decision, reason });
      setSent(r.approval_request.id);
      setDec(null);
      setReason('');
      await reload();
    } catch (e) {
      setProblem(errorText(e, 'The decision could not be sent.'));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<FleetShortfall>[] = [
    { key: 'shift', label: 'Shift', render: (s) => <Link href={`/ops/fleet/shifts/${s.shift_id}`}>Handover record</Link> },
    { key: 'owner', label: 'Owner', render: (s) => ownerName(owners.rows?.find((o) => o.id === s.fleet_owner_id)) },
    { key: 'amt', label: 'Short by', num: true, sortValue: (s) => s.amount_minor, render: (s) => formatMinor(s.amount_minor, s.currency) },
    { key: 'status', label: 'Status', render: (s) => <StatusChip tone={s.status === 'pending' ? 'caution' : s.status === 'cleared' ? 'good' : 'neutral'}>{s.status === 'cleared' ? 'Cleared (received in full)' : s.status}</StatusChip> },
    { key: 'apr', label: 'Approval', render: (s) => (s.approval_request_id
      ? <PageLink page="approvals" href={`/ops/approvals?id=${s.approval_request_id}`}>View approval</PageLink> : '—') },
    ...(manage ? [{ key: 'act', label: '', render: (s: FleetShortfall) => (s.status === 'pending' && !s.approval_request_id ? (
      <span className="ops-form__row">
        <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setDec({ row: s, decision: 'confirm' })}>Confirm</button>
        <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setDec({ row: s, decision: 'waive' })}>Waive</button>
      </span>) : null) }] : []),
  ];

  return (
    <>
      <PageHeader title="Cash shortfalls" subtitle="Confirming or waiving needs a second person to approve it."
        actions={<Filters<View> value={view} onChange={setView} options={[{ key: 'pending', label: 'Pending' }, { key: 'decided', label: 'Decided' }]} />} />
      <ActionNotice
        notice={sent ? { kind: 'pending', text: <>Sent for approval. <PageLink page="approvals" href={`/ops/approvals?id=${sent}`}>Open the approval request</PageLink></> } : null}
        onDismiss={() => setSent(null)} />
      <Panel flush>
        <Loaded rows={rows && shown} error={error} onRetry={reload} empty={{ title: view === 'pending' ? 'No pending shortfalls' : 'Nothing decided yet' }}>
          <DataTable caption="Cash shortfalls" rows={shown} columns={columns} rowKey={(s) => s.id} maxHeight={false} />
        </Loaded>
      </Panel>
      <FormDrawer open={!!dec} title={dec?.decision === 'waive' ? 'Waive this shortfall' : 'Confirm this shortfall'} submit="Send for approval"
        busy={busy} error={problem} onClose={() => { setDec(null); setProblem(null); }} onSubmit={decide}>
        <Field id="sf-reason" label="Reason">
          <textarea id="sf-reason" className="input" rows={3} minLength={5} required value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </FormDrawer>
    </>
  );
}
