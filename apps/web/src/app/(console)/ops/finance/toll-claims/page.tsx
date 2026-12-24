'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, openApiFile } from '@/lib/api';
import { refFrom } from '@/lib/refs';
import { stamp } from '@/lib/consoleTime';
import { FinanceNav } from '@/components/console/finance';
import { ListPage, type ListColumn, type ListView } from '@/components/console/kit/ListPage';
import { RecordPanel } from '@/components/console/kit/RecordPanel';
import { RecordFacts } from '@/components/console/kit/ListBits';
import { StatusChip, type ChipTone } from '@/components/console/kit/StatusChip';

/**
 * Toll claims (trip charges step 3, 29 Nov): a toll a driver paid that was not in the trip's locked
 * fare, claimed within 48 hours with the receipt. One person with finance.adjust sends it for
 * approval with a reason; a second person approves it on Approvals and it is paid back into the
 * driver's balance. Tolls in the fare were already paid back with the trip, so the record shows them.
 */
type Claim = {
  id: number;
  trip_id: number;
  trip_ref: string | null;
  driver_id: number;
  driver_name: string;
  plaza: string;
  note: string;
  amount: string;
  currency: string;
  status: 'submitted' | 'sent_for_approval' | 'paid' | 'rejected';
  status_words: string;
  decision_reason: string;
  created_at: string | null;
  decided_at: string | null;
  approval_request_id: number | null;
  in_fare: string[];
};

const TONE: Record<Claim['status'], ChipTone> = {
  submitted: 'caution', sent_for_approval: 'info', paid: 'good', rejected: 'neutral',
};

function money(c: Claim) {
  const n = Number(c.amount);
  return c.currency === 'INR' ? `₹${Math.round(n).toLocaleString('en-IN')}` : `${c.currency === 'USD' ? '$' : `${c.currency} `}${n.toFixed(2)}`;
}

export default function TollClaimsPage() {
  const [rows, setRows] = useState<Claim[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState('submitted');
  const [open, setOpen] = useState<Claim | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api.get<{ results: Claim[] }>('/driver/admin/toll-claims/');
      setRows(d.results);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiError && e.fromServer ? e.message : 'Toll claims could not be loaded.');
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function act(kind: 'send' | 'reject') {
    if (!open) return;
    setBusy(true);
    setNote(null);
    try {
      const c = await api.post<Claim & { approval_request_id?: number }>(`/driver/admin/toll-claims/${open.id}/${kind}/`, { reason });
      setOpen(c);
      setReason('');
      setNote(kind === 'send'
        ? 'Sent for approval. A second person approves it on Approvals.'
        : 'Marked not paid. The driver sees the reason.');
      await load();
    } catch (e) {
      setNote(e instanceof ApiError && e.fromServer ? e.message : 'That did not go through. Try again.');
    } finally {
      setBusy(false);
    }
  }

  async function receipt(c: Claim) {
    try {
      // 24 Dec: the photo comes through the signed-in API; a storage link never reaches the console.
      await openApiFile(`/driver/admin/toll-claims/${c.id}/receipt/`);
    } catch (e) {
      setNote(e instanceof ApiError && e.fromServer ? e.message : 'The receipt could not be opened.');
    }
  }

  const shown = (rows ?? []).filter((r) => (view === '' ? true : view === 'done' ? r.status === 'paid' || r.status === 'rejected' : r.status === view));
  const count = (s: string) => (rows ?? []).filter((r) => r.status === s).length;
  const views: ListView[] = [
    { key: 'submitted', label: 'To review', count: rows ? count('submitted') : undefined },
    { key: 'sent_for_approval', label: 'Waiting for approval', count: rows ? count('sent_for_approval') : undefined },
    { key: 'done', label: 'Done', count: rows ? count('paid') + count('rejected') : undefined },
    { key: '', label: 'All', count: rows?.length },
  ];
  const columns: ListColumn<Claim>[] = [
    { key: 'trip', label: 'Trip', width: '7rem', primary: true, render: (r) => refFrom(r, 'trip_ref', 'Trip') },
    { key: 'driver', label: 'Driver', render: (r) => r.driver_name || `Driver ${r.driver_id}` },
    { key: 'plaza', label: 'Toll', render: (r) => r.plaza },
    { key: 'amount', label: 'Amount', num: true, render: (r) => money(r) },
    { key: 'status', label: 'Status', render: (r) => <StatusChip tone={TONE[r.status] ?? 'neutral'}>{r.status_words}</StatusChip> },
    { key: 'when', label: 'Claimed', num: true, render: (r) => (r.created_at ? stamp(r.created_at) : '—') },
  ];

  return (
    <>
      <FinanceNav />
      <div className={open ? 'ops-split' : undefined}>
        <ListPage<Claim>
          pageKey="finance-toll-claims"
          title="Toll claims"
          summary="Tolls drivers paid that were not in the fare, claimed within 48 hours with the receipt. Paid back after a second person approves."
          views={views}
          view={view}
          onView={(k) => { setView(k); setOpen(null); }}
          columns={columns}
          rows={shown}
          rowKey={(r) => r.id}
          total={rows ? shown.length : null}
          page={1}
          pageSize={200}
          onPage={() => {}}
          onRow={(r) => { setOpen(r); setReason(''); setNote(null); }}
          activeKey={open?.id ?? null}
          loading={rows === null && !error}
          error={error}
          empty="No toll claims here."
        />
        {open ? (
          <RecordPanel
            label="Toll claim"
            title={`${open.plaza} · ${money(open)}`}
            refId={refFrom(open, 'trip_ref', 'Trip')}
            onClose={() => setOpen(null)}
            subtitle={open.driver_name || `Driver ${open.driver_id}`}
            status={<StatusChip tone={TONE[open.status] ?? 'neutral'}>{open.status_words}</StatusChip>}
            actions={(
              <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => void receipt(open)}
                data-testid="toll-claim-receipt">View receipt</button>
            )}
            tabs={[{
              key: 'claim', label: 'Claim', content: (
                <>
                  <RecordFacts rows={[
                    ['Trip', refFrom(open, 'trip_ref', 'Trip')],
                    ['Toll', open.plaza],
                    ['Amount on the receipt', money(open)],
                    ['Driver note', open.note || '—'],
                    ['Already in the fare (paid back with the trip)', open.in_fare.length ? open.in_fare.join(' · ') : 'No tolls or fees'],
                    ['Claimed', open.created_at ? stamp(open.created_at) : '—'],
                    ...(open.decision_reason ? [['Reason', open.decision_reason] as [string, string]] : []),
                    ...(open.approval_request_id ? [['Approval', <a key="apr" href={`/ops/approvals?id=${open.approval_request_id}`}>Open on Approvals</a>] as [string, React.ReactNode]] : []),
                  ]} />
                  {open.status === 'submitted' ? (
                    <div className="ops-confirm" data-testid="toll-claim-decide">
                      <label className="ops-field">
                        <span>Reason (the checker and the audit log read it)</span>
                        <textarea className="ops-select" rows={2} value={reason} onChange={(e) => setReason(e.target.value)}
                          data-testid="toll-claim-reason" />
                      </label>
                      <div className="ops-row" style={{ gap: 8 }}>
                        <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" disabled={busy || !reason.trim()}
                          onClick={() => void act('send')} data-testid="toll-claim-send">Send for approval</button>
                        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" disabled={busy || !reason.trim()}
                          onClick={() => void act('reject')} data-testid="toll-claim-reject">Not paid</button>
                      </div>
                    </div>
                  ) : null}
                  {note ? <p className="ops-note" role="status">{note}</p> : null}
                </>
              ),
            }]}
          />
        ) : null}
      </div>
    </>
  );
}
