'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { Column, DataTable, PageHeader, Panel } from '@/components/console/ui';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { Field, FormDrawer, Loaded } from '@/components/console/fleet/parts';
import { type FleetOwner, errorText, ownerName, useFleetList } from '@/lib/fleet';

/** Fleet owners: SaaradhiGo's own row per country, and partners. Each opens its profile. */
export default function FleetOwnersPage() {
  const access = useAdminAccess();
  const { rows, error, reload } = useFleetList<FleetOwner>('/fleet/admin/owners/');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [f, setF] = useState({ kind: 'partner', country: 'IN', legal_name: '', trading_name: '', contact_email: '' });

  async function create() {
    setBusy(true);
    setProblem(null);
    try {
      await api.post('/fleet/admin/owners/', f);
      setOpen(false);
      setF({ ...f, legal_name: '', trading_name: '', contact_email: '' });
      await reload();
    } catch (e) {
      setProblem(errorText(e, 'The owner could not be added.'));
    } finally {
      setBusy(false);
    }
  }

  const columns: Column<FleetOwner>[] = [
    { key: 'name', label: 'Owner', sortValue: (o) => ownerName(o), render: (o) => <Link href={`/ops/fleet/owners/${o.id}`}>{ownerName(o)}</Link> },
    { key: 'kind', label: 'Kind', render: (o) => (o.kind === 'saaradhigo' ? 'SaaradhiGo' : 'Partner') },
    { key: 'country', label: 'Country', sortValue: (o) => o.country, render: (o) => o.country },
    { key: 'status', label: 'Status', render: (o) => <StatusChip tone={o.status === 'active' ? 'good' : 'info'}>{o.status}</StatusChip> },
    { key: 'alert', label: 'Overdue alert', num: true, render: (o) => `${o.overdue_alert_minutes} min` },
    { key: 'cash', label: 'Cash window', num: true, render: (o) => `${o.cash_window_hours} h` },
  ];

  return (
    <>
      <PageHeader
        title="Fleet owners"
        subtitle="Who owns the cars on the platform."
        actions={can(access, 'fleet.manage')
          ? <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => setOpen(true)}>Add owner</button> : null}
      />
      <Panel flush>
        <Loaded rows={rows} error={error} onRetry={reload} empty={{ title: 'No fleet owners yet', detail: 'Add the first owner to start listing cars.' }}>
          <DataTable caption="Fleet owners" rows={rows ?? []} columns={columns} rowKey={(o) => o.id} maxHeight={false} />
        </Loaded>
      </Panel>
      <FormDrawer open={open} title="Add owner" submit="Add owner" busy={busy} error={problem} onClose={() => setOpen(false)} onSubmit={create}>
        <Field id="fo-kind" label="Kind">
          <select id="fo-kind" className="ops-select" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="partner">Partner</option>
            <option value="saaradhigo">SaaradhiGo</option>
          </select>
        </Field>
        <Field id="fo-country" label="Country">
          <select id="fo-country" className="ops-select" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })}>
            <option value="IN">India</option>
            <option value="US">United States</option>
          </select>
        </Field>
        <Field id="fo-legal" label="Legal name">
          <input id="fo-legal" className="input" required value={f.legal_name} onChange={(e) => setF({ ...f, legal_name: e.target.value })} />
        </Field>
        <Field id="fo-trading" label="Trading name">
          <input id="fo-trading" className="input" value={f.trading_name} onChange={(e) => setF({ ...f, trading_name: e.target.value })} />
        </Field>
        <Field id="fo-email" label="Contact email">
          <input id="fo-email" type="email" className="input" value={f.contact_email} onChange={(e) => setF({ ...f, contact_email: e.target.value })} />
        </Field>
      </FormDrawer>
    </>
  );
}
