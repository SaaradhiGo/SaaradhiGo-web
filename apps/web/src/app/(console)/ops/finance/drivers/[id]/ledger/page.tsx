'use client';

import { refFrom, refOf } from '@/lib/refs';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { can, useAdminAccess } from '@/lib/adminScope';
import { useDensity } from '@/lib/consolePrefs';
import { stamp, timeZoneFor, zoneAbbreviation } from '@/lib/consoleTime';
import { formatWhole } from '@/lib/trips';
import { roundWhole, wholeRow, wholeTotals } from '@/lib/ledgerDisplay';
import {
  LEDGER_KIND, LEDGER_PURPOSE, cityName, formatMinor as exactMinor, isDate, rangeProblem,
} from '@/lib/finance';
import { canAdjustBalance } from '@/lib/financeActions';
import { carryOverWords, type PayoutHoldRow, type RecoveryDebtRow } from '@/lib/fraud';
import { ReleaseDrawer } from '@/components/console/fraud/FlagMoney';
import { AdjustBalanceDrawer } from '@/components/console/FinanceActionDrawers';
import { PageLink } from '@/components/console/PageLink';
import { RecordPanel, type RecordTab } from '@/components/console/kit/RecordPanel';
import { StatusChip } from '@/components/console/kit/StatusChip';
import { Pager, RangeBar } from '@/components/console/finance';
import {
  Column, DataTable, Empty, ErrorState, MetricTile, Panel, Skeleton, TableToolbar,
  TileGrid,
} from '@/components/console/ui';
import { plural } from '@/lib/plural';

/**
 * One driver's statement: opening balance, what moved, closing balance.
 *
 * The closing balance is the opening plus the movements, and when the range
 * ends now it is the driver's available balance. If the wallet holds money
 * the ledger cannot explain, the page says so in words rather than closing on
 * a different figure. Memo lines (a payout being paid, a fare adjustment)
 * are shown but move nothing in the wallet and are never in a sum.
 */
type Entry = {
  id: number; at: string; kind: string; purpose: string; label?: string; funded_by?: 'platform'; direction: 'credit' | 'debit';
  amount_minor: number; currency: string; running_balance_minor: number; status: string;
  trip_id: number | null; withdrawal_id: number | null;
  adjustment?: { approval_request_id: number; reason_code: string | null; note: string | null } | null;
  settlement?: { gross_fare_minor: number; commission_percent: string; commission_amount_minor: number;
    driver_net_minor: number; payment_method: string; version: number };
};
type Memo = {
  id: string; at: string; kind: string; amount_minor: number; currency: string; note: string;
  trip_id?: number; withdrawal_id?: number;
};
type Deduction = { withdrawal_id: number | null; amount_minor: number; payout_gross_minor: number;
  percent_cap: number; at: string };
type LedgerDebt = RecoveryDebtRow & { flag_id: number; closed_at: string | null;
  approval_request_id: number; deductions: Deduction[] };
type Ledger = {
  held_rewards?: { minor: number; currency: string;
    holds: Array<{ id: number; amount_minor: number; kind: string; flag_id: number; release_at: string }> };
  recovery?: { debts: LedgerDebt[]; max_percent_per_payout: number; remaining_minor: number };
  payout_hold?: (PayoutHoldRow & { flag_id: number }) | null;
  driver: { id: number; driver_name: string; home_city: { code: string; name: string } | null };
  range: { from: string; to: string; timezone: string };
  has_wallet: boolean;
  currency: string | null;
  opening_minor?: number; credits_minor?: number; debits_minor?: number; closing_minor?: number;
  balance_minor?: number; unexplained_minor?: number; other_currency_rows?: number;
  entries: { count: number; page: number; page_size: number; results: Entry[] };
  memo: Memo[];
};

/** 2 Dec review: India reads in whole rupees here; the ledger keeps its stored paise (display only). */
function money(minor: number | null | undefined, currency: string | null | undefined, signed = false): string {
  return (currency ?? '').toUpperCase() === 'INR' ? formatWhole(minor, currency, { signed }) : exactMinor(minor, currency, { signed });
}

/** India's whole-rupee view adds up as shown (ledgerDisplay.ts); other currencies show exact amounts. */
const whole = (currency: string | null | undefined) => (currency ?? '').toUpperCase() === 'INR';

function LedgerInner() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const router = useRouter();
  const search = useSearchParams();
  const from = isDate(search.get('from')) ? (search.get('from') as string) : '';
  const to = isDate(search.get('to')) ? (search.get('to') as string) : '';
  const page = Math.max(1, Number(search.get('page')) || 1);

  const access = useAdminAccess();
  const [density, setDensity] = useDensity();
  const [adjusting, setAdjusting] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [notice, setNotice] = useState<{ text: string; kind: 'pending' | 'done' } | null>(null);
  const [data, setData] = useState<Ledger | null>(null);
  const [error, setError] = useState<{ status: number; message: string } | null>(null);

  const load = useCallback(async () => {
    setData(null);
    setError(null);
    if (from && to) {
      const problem = rangeProblem(from, to);
      if (problem) { setError({ status: 400, message: problem }); return; }
    }
    const q = new URLSearchParams();
    if (from && to) { q.set('from', from); q.set('to', to); }
    if (page > 1) q.set('page', String(page));
    try {
      setData(await api.get<Ledger>(`/payments/admin/drivers/${id}/ledger/${q.toString() ? `?${q}` : ''}`));
    } catch (err) {
      setError(err instanceof ApiError
        ? { status: err.status, message: err.fromServer ? err.message : 'We could not load this statement.' }
        : { status: 0, message: 'We could not load this statement.' });
    }
  }, [id, from, to, page]);

  useEffect(() => { void load(); }, [load]);

  const go = (next: { from?: string; to?: string; page?: number }) => {
    const q = new URLSearchParams();
    const f = next.from ?? from;
    const t = next.to ?? to;
    if (f && t) { q.set('from', f); q.set('to', t); }
    if ((next.page ?? 1) > 1) q.set('page', String(next.page));
    router.push(`/ops/finance/drivers/${id}/ledger${q.toString() ? `?${q}` : ''}`);
  };

  const tz = timeZoneFor(data?.driver.home_city?.code);
  const cur = data?.currency ?? '';
  const entries = data?.entries.results ?? [];
  const totalPages = data ? Math.max(1, Math.ceil(data.entries.count / data.entries.page_size)) : 1;

  const columns: Column<Entry>[] = [
    { key: 'at', label: 'When', width: '9.5rem', num: true, render: (e) => stamp(e.at, tz) },
    {
      key: 'kind', label: 'Entry',
      render: (e) => (
        <>
          {e.label ?? LEDGER_PURPOSE[e.purpose] ?? LEDGER_KIND[e.kind] ?? e.kind.replace(/_/g, ' ')}
          {e.trip_id ? <> · <PageLink page="trips" href={`/ops/trips/${e.trip_id}`}>trip #{e.trip_id}</PageLink></> : null}
          {e.adjustment ? (
            <span className="muted">
              {' '}· {(e.adjustment.reason_code ?? '').replace(/_/g, ' ')}{e.adjustment.note ? `: ${e.adjustment.note}` : ''} · {refFrom(e.adjustment, 'approval_ref', 'approval request')}
            </span>
          ) : null}
          {e.settlement ? (
            <span className="muted">
              {' '}· gross {money(e.settlement.gross_fare_minor, e.currency)} at {Number(e.settlement.commission_percent)}% commission
            </span>
          ) : null}
        </>
      ),
    },
    { key: 'status', label: 'Status', width: '7rem', hideBelow: 1100, render: (e) => e.status },
    { key: 'amount', label: 'Amount', num: true, width: '9rem', render: (e) => money(whole(e.currency) ? wholeRow(e.amount_minor, e.running_balance_minor).amount : e.amount_minor, e.currency, true) },
    { key: 'running', label: 'Balance', num: true, width: '9rem', render: (e) => money(whole(e.currency) ? roundWhole(e.running_balance_minor) : e.running_balance_minor, e.currency) },
  ];
  const memoColumns: Column<Memo>[] = [
    { key: 'at', label: 'When', width: '9.5rem', num: true, render: (m) => stamp(m.at, tz) },
    { key: 'kind', label: 'Event', render: (m) => LEDGER_KIND[m.kind] ?? m.kind.replace(/_/g, ' ') },
    { key: 'amount', label: 'Amount', num: true, width: '9rem', render: (m) => money(m.amount_minor, m.currency) },
    { key: 'note', label: 'Note', hideBelow: 1100, render: (m) => m.note },
  ];

  const hasHolds = Boolean(data && data.has_wallet && cur && (
    data.payout_hold || (data.recovery?.debts.length ?? 0) > 0 || (data.held_rewards?.minor ?? 0) > 0));
  // Kept across reloads so the panel does not read as a different record while the page reloads.
  const who = useRef({ name: '', code: '' });
  if (data) who.current = { name: data.driver.driver_name || refOf(data.driver), code: refOf(data.driver) };

  const shownTotals = data && whole(cur) && data.opening_minor != null && data.debits_minor != null && data.closing_minor != null
    ? wholeTotals({ opening: data.opening_minor, debits: data.debits_minor, closing: data.closing_minor }) : null;
  const tabs: RecordTab[] = [
    { key: 'statement', label: 'Statement', content: (
      <div className="grid gap-4">
      {data && data.has_wallet && cur && (
        <TileGrid>
          <MetricTile label="Opening" value={money(shownTotals?.opening ?? data.opening_minor, cur)} />
          <MetricTile label="Credits" tone="good" value={money(shownTotals?.credits ?? data.credits_minor, cur)} />
          <MetricTile label="Debits" value={money(shownTotals?.debits ?? data.debits_minor, cur)} />
          <MetricTile label="Closing" tone="money" value={money(shownTotals?.closing ?? data.closing_minor, cur)}
            note={`Available balance now ${money(data.balance_minor, cur)}`} />
        </TileGrid>
      )}
      {data && data.has_wallet && (data.unexplained_minor ?? 0) !== 0 && (
        <div className="ops-note ops-note--warn mb-4" role="alert">
          <b>The wallet and the ledger disagree.</b> The wallet holds {money(data.unexplained_minor, cur)}{' '}
          that no ledger row explains. The closing balance above is what the ledger adds up to;
          the available balance is what the wallet holds. Neither has been changed.
        </div>
      )}
      {data && (data.other_currency_rows ?? 0) > 0 && (
        <div className="ops-note ops-note--warn mb-4" role="alert">
          {data.other_currency_rows} ledger row{data.other_currency_rows === 1 ? ' is' : 's are'} in another
          currency than this wallet and {data.other_currency_rows === 1 ? 'is' : 'are'} not included here.
        </div>
      )}

      <Panel flush>
        <RangeBar from={data?.range.from ?? from} to={data?.range.to ?? to} idPrefix="ledger"
          onApply={(r) => go({ ...r, page: 1 })} />
        <TableToolbar
          summary={data && data.has_wallet ? `${data.entries.count} movement${data.entries.count === 1 ? '' : 's'}` : null}
          density={density}
          onDensity={setDensity}
        />
        {data === null && !error ? (
          <div className="ops-skel-rows" aria-busy="true" aria-live="polite">
            <span className="sr-only">Loading the statement</span>
            <Skeleton kind="row" count={6} />
          </div>
        ) : error ? (
          error.status === 404 ? (
            <Empty title="Driver not found" detail="They do not exist, or they are not in a place you can see." />
          ) : error.status === 403 ? (
            <Empty error title="You cannot open this statement" detail={error.message} />
          ) : (
            <div className="p-4">
              <ErrorState title="The statement could not be loaded"
                detail={`${error.message} This is not the same as there being no movements.`}
                onRetry={() => void load()} />
            </div>
          )
        ) : data && !data.has_wallet ? (
          <Empty title="No driver wallet" detail="This driver has no settlement wallet yet, so there is nothing to show." />
        ) : entries.length === 0 ? (
          <Empty title="No movements in this range"
            detail="The opening and closing balances above are equal; nothing moved." />
        ) : (
          <>
            <DataTable caption="Ledger entries" rows={entries} columns={columns} rowKey={(e) => e.id} density={density} />
            <Pager page={data?.entries.page ?? 1} totalPages={totalPages} onPage={(p) => go({ page: p })} />
          </>
        )}
      </Panel>

      </div>
    ) },
    ...(hasHolds ? [{ key: 'holds', label: 'Recoveries & holds', content: data ? (
      <Panel title="Recoveries, held rewards and payout hold">
          {data.payout_hold ? (
            <div className="ops-note ops-note--warn mb-3" role="status">
              <b>Payouts are on hold until {stamp(data.payout_hold.expires_at, tz)}.</b>{' '}
              A suspended driver, approved by a second admin ({refFrom(data.payout_hold, 'approval_ref', 'approval request')}); it ends by
              itself after at most {plural(data.payout_hold.max_days, 'day')} unless it is renewed. The weekly run skips this driver
              and lists them as held.{' '}
              {can(access, 'finance.payout') ? (
                <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setReleasing(true)}>
                  Release the hold…
                </button>
              ) : null}
            </div>
          ) : null}
          {(data.held_rewards?.minor ?? 0) > 0 ? (
            <p className="m-0 mb-3">
              <b>{money(data.held_rewards?.minor, cur)}</b> of rewards are pending review. They stay in the wallet but
              are left out of the next payout and of what the driver can withdraw; they are released by themselves
              after the country&rsquo;s hold period, or when the flag is dismissed.
            </p>
          ) : null}
          {(data.recovery?.debts.length ?? 0) > 0 ? (
            <DataTable caption="Recoveries of rewards" rows={data.recovery?.debts ?? []} rowKey={(d) => d.id}
              density="compact" maxHeight={false}
              columns={[
                { key: 'id', label: 'Recovery', width: '8rem', render: (d) => refFrom(d, 'approval_ref', 'Recovery request') },
                { key: 'req', label: 'Approved', num: true, render: (d) => money(d.requested_minor, d.currency) },
                { key: 'rec', label: 'Collected', num: true, render: (d) => money(d.recovered_minor, d.currency) },
                { key: 'rem', label: 'Carry-over', num: true, render: (d) => money(d.remaining_minor, d.currency) },
                { key: 'note', label: 'Payouts so far', hideBelow: 1100, render: (d) => (
                  d.deductions.length === 0
                    ? 'None yet'
                    : `${d.deductions.map((x) => `${money(x.amount_minor, d.currency)} of ${money(x.payout_gross_minor, d.currency)}`).join(', ')} · ${carryOverWords(d, (m, c) => money(m, c))}`
                ) },
              ]} />
          ) : null}
          {(data.recovery?.debts.length ?? 0) > 0 ? (
            <p className="help m-0 mt-2">
              A payout is reduced by at most {data.recovery?.max_percent_per_payout}% for a recovery; the rest carries to the next one.
            </p>
          ) : null}
      </Panel>
    ) : null }] : []),
    ...(data && data.memo.length > 0 ? [{ key: 'memo', label: `Memo · ${data.memo.length}`, content: (
      <Panel title="Also in this range (moves no money in the wallet)" flush>
        <DataTable caption="Memo lines" rows={data?.memo ?? []} columns={memoColumns} rowKey={(m) => m.id}
          density="compact" maxHeight={false} />
      </Panel>
    ) }] : []),
  ];

  return (
    <>
      <p className="ops-record-page__back"><Link href="/ops/finance">Finance</Link></p>
      {notice && (
        <div className={notice.kind === 'pending' ? 'ops-confirm mb-4' : 'alert-success mb-4'} role="status">
          <b>{notice.text}</b>
        </div>
      )}
      <div className="ops-record-page ops-record-page--wide">
        <RecordPanel
          label="Driver ledger"
          title={who.current.name || `Driver ${id}`}
          refId={who.current.code || '—'}
          subtitle={data ? (
            <>
              {cityName(data.driver.home_city)} · Times in {zoneAbbreviation(data.range.timezone)} ·{' '}
              <PageLink page="drivers" href={`/ops/drivers/${data.driver.id}`}>Driver record</PageLink>
            </>
          ) : 'A driver statement.'}
          status={data && data.has_wallet && cur ? (
            <>
              <StatusChip tone="neutral">Balance {money(data.balance_minor, cur)}</StatusChip>
              {data.payout_hold ? <> <StatusChip tone="caution">Payouts on hold</StatusChip></> : null}
            </>
          ) : undefined}
          actions={data && data.has_wallet && cur && canAdjustBalance(access) ? (
            <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => setAdjusting(true)}>
              Adjust balance
            </button>
          ) : undefined}
          tabs={tabs}
        />
      </div>
      {releasing && data?.payout_hold ? (
        <ReleaseDrawer hold={data.payout_hold} path={`/payments/admin/payout-holds/${data.payout_hold.id}/release/`}
          onClose={() => setReleasing(false)}
          onDone={(text) => { setNotice({ text, kind: 'done' }); void load(); }} />
      ) : null}
      {adjusting && data && cur ? (
        <AdjustBalanceDrawer
          driverId={data.driver.id} driverName={data.driver.driver_name || refOf(data.driver)}
          currency={cur} balanceMinor={data.balance_minor ?? null}
          onClose={() => setAdjusting(false)}
          onDone={(text, kind) => { setNotice({ text, kind }); void load(); }}
        />
      ) : null}
    </>
  );
}

export default function DriverLedgerPage() {
  return (
    <Suspense fallback={<div className="ops-skel-rows" aria-busy="true"><Skeleton kind="row" count={6} /></div>}>
      <LedgerInner />
    </Suspense>
  );
}
