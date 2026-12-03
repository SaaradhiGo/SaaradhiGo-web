/**
 * Gate (8 Nov): no signed-in card waits forever. A brand-new driver sees
 * zeros and empty messages, a failing API shows the error with Try again (and
 * Try again works), a request that never answers becomes an error after two tries of ten
 * seconds, and nothing on the page is a "…" or "•••" placeholder.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { DriverDashboard } from './DriverDashboard';
import { DriverEarnings } from './DriverEarnings';
import { DriverPayouts } from './DriverPayouts';
import { DriverTrips } from './DriverTrips';

vi.mock('next/navigation', () => ({
  usePathname: () => '/driver',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const ZERO = (period: string) => ({
  period, start: '2026-11-09', end: '2026-11-15', timezone: 'Asia/Kolkata', currency: 'INR',
  trips: 0, gross: '0.00', commission: '0.00', net: '0.00', cash_collected: '0.00', unresolved_trips: 0,
});
const DAYS = ['2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06', '2026-11-07', '2026-11-08', '2026-11-09']
  .map((date) => ({ date, trips: 0, gross: '0.00', commission: '0.00', net: '0.00' }));

// What QA's API answers for a driver with no trips, ledger rows or payouts.
const HISTORY = {
  period: 'month', start: '2026-11-01', end: '2026-11-30', timezone: 'Asia/Kolkata', currency: 'INR', today: '2026-11-10',
  joined: '2026-11-10', has_prev: false, has_next: false, prev: '2026-10-01', next: '2026-12-01',
  summary: { trips: 0, days_driven: 0, fares: '0.00', avg_fare: '0.00', commission: '0.00', daily_fee: '0.00', platform_fee: '0.00',
    tips: '0.00', tip_riders: 0, earned: '0.00', paid_to_bank: '0.00', payouts: 0, cash_collected: '0.00', unresolved_trips: 0,
    fee_note: '', tips_enabled: false },
  chart: { unit: 'day', bars: [{ key: '2026-11-01', earned: '0.00', trips: 0 }] },
};

function newDriver(path: string): unknown {
  if (path.startsWith('/driver/earnings/history/')) return HISTORY;
  if (path.startsWith('/driver/earnings/months/')) return { currency: 'INR', joined: '2026-11', months: [] };
  if (path.startsWith('/driver/earnings/period/')) return ZERO(new URLSearchParams(path.split('?')[1]).get('period') ?? 'week');
  if (path.startsWith('/driver/earnings/daily/')) return { days: DAYS, currency: 'INR', timezone: 'Asia/Kolkata' };
  if (path.startsWith('/driver/withdrawals/balance/')) return { available_balance: 0.0, currency: 'INR', withdrawals_available: false };
  if (path.startsWith('/driver/withdrawals/history/')) return { count: 0, results: [] };
  if (path.startsWith('/driver/earnings/')) return { count: 0, results: [] };
  if (path.startsWith('/ride/driver-history/')) return { count: 0, results: [] };
  if (path.startsWith('/driver/driver/onboarding/')) return { driver_documents: [], vehicle_documents: [] };
  if (path.startsWith('/driver/vehicles/')) return [];
  if (path.startsWith('/driver/driver/profile/')) return { status: 'off', total_trips: 0, ratings: null };
  return {};
}

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/area/api', () => ({
  areaToken: async () => 't',
  areaPost: async () => ({}),
  areaGet: (path: string) => api.get(path),
}));

const page = (ui: React.ReactNode) => render(<LocaleProvider>{ui}</LocaleProvider>);
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });
const PLACEHOLDER = /…|•••/;

beforeEach(() => { api.get.mockReset(); api.get.mockImplementation(async (p: string) => newDriver(p)); });
// Unmount every page before the next test, so no timer (the search box's 300 ms) outlives its environment.
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('a brand-new driver sees zeros, not dots', () => {
  it('dashboard: ₹0 today, this week and ready to withdraw; seven ₹0 bars', async () => {
    const { container } = page(<DriverDashboard />);
    await settle();
    const text = container.textContent ?? '';
    expect(text).not.toMatch(PLACEHOLDER);
    // Whole rupees (23 Nov): "₹0" sits right before "0 trips" in the text, so count the sign.
    expect(text.match(/₹0/g)?.length).toBeGreaterThanOrEqual(3);
    expect(text).not.toMatch(/₹0\.00/);
    // No trips yet: "Your first ride" in place of the 7-day chart (10 Nov v2).
    expect(container.querySelector('[data-testid="first-ride"]')).not.toBeNull();
    expect(container.querySelector('.askel')).toBeNull();
  });

  it('earnings: every amount ₹0 and "No platform fee", nothing left loading', async () => {
    const { container } = page(<DriverEarnings />);
    await settle();
    expect(container.textContent).not.toMatch(PLACEHOLDER);
    const lines = [...container.querySelectorAll('[data-stat]')].map((e) => e.textContent);
    expect(lines).toHaveLength(3);   // 2 Dec: no "Trip fares" tile when it equals "You earned"
    // 18 Nov: a zero fee reads "No platform fee" rather than an amount.
    // 19 Nov (owner): India's earnings read in whole rupees.
    lines.forEach((l, i) => expect(l).toMatch(i === 1 ? /^No platform fee$/ : /₹0(?!\.)/));
    expect(container.querySelector('.askel')).toBeNull();
  });

  it('trips: "No trips yet" with how to get the first one', async () => {
    const { container } = page(<DriverTrips />);
    await settle();
    expect(container.textContent).toContain('No trips yet');
    expect(container.textContent).toContain('Go online in the driver app to get your first ride request.');
    expect(container.textContent).not.toMatch(PLACEHOLDER);
  });

  it('payouts: ₹0 ready and "No payouts yet"', async () => {
    const { container } = page(<DriverPayouts />);
    await settle();
    expect(container.textContent).toContain('₹0');
    expect(container.textContent).toContain('No payouts yet');
    expect(container.textContent).not.toMatch(PLACEHOLDER);
    expect(container.textContent).toContain('more cash than you earned');   // the cash note, where cash is taken
  });

  it('payouts in Idaho (cash banned, 49-3712): no cash wording', async () => {
    api.get.mockImplementation(async (p: string) => (p.startsWith('/driver/earnings/period/')
      ? { ...ZERO('today'), timezone: 'America/Boise', currency: 'USD', cash_allowed: false } : newDriver(p)));
    const { container } = page(<DriverPayouts />);
    await settle();
    expect(container.textContent).toContain('No payouts yet');
    expect(container.textContent).not.toContain('cash');
  });
});

describe('a failing API shows the error, and Try again works', () => {
  it('earnings fail: the error and Try again; the other cards still show', async () => {
    let fail = true;
    api.get.mockImplementation(async (p: string) => {
      if (fail && p.startsWith('/driver/earnings/history/')) throw new Error('HTTP 500');
      return newDriver(p);
    });
    const { container, getAllByText } = page(<DriverEarnings />);
    await settle();
    expect(container.textContent).toContain("We couldn't load your earnings.");
    expect(container.textContent).toContain('All months'); // the months table still loads
    fail = false;
    await act(async () => { fireEvent.click(getAllByText('Try again')[0]); });
    await settle();
    expect(container.textContent).not.toContain("We couldn't load your earnings.");
    expect(container.querySelectorAll('[data-stat]')).toHaveLength(3);
  });

  it('a request that never answers is tried once more, then an error after twenty seconds, not endless loading', async () => {
    vi.useFakeTimers();
    api.get.mockImplementation((p: string) => (p.startsWith('/driver/earnings/period/') ? new Promise(() => {}) : Promise.resolve(newDriver(p))));
    const { container } = page(<DriverDashboard />);
    await act(async () => { await vi.advanceTimersByTimeAsync(100); });
    expect(container.querySelector('.askel')).not.toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(container.textContent).not.toContain("We couldn't load your earnings.");   // the quiet second try
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(container.textContent).toContain("We couldn't load your earnings.");
    expect(container.textContent).not.toMatch(PLACEHOLDER);
  });
});

describe('owner ruling, 16 Nov: drive before payout setup', () => {
  it('dashboard: "Waiting for payout setup" and a link to set up payouts', async () => {
    api.get.mockImplementation(async (p: string) => (p.startsWith('/driver/requirements/')
      ? { payout_method: { kind: 'stripe', stripe_status: 'not_started', held_until: null, ready: false } }
      : newDriver(p)));
    const { container } = page(<DriverDashboard />);
    await settle();
    expect(container.querySelector('[data-testid="balance-label"]')?.textContent).toBe('Waiting for payout setup');
    const banner = container.querySelector('[data-testid="payout-setup-banner"]');
    expect(banner?.textContent).toContain('Set up payouts to get paid');
    expect(banner?.getAttribute('href')).toContain('/driver/setup/payouts');
  });

  it('2 Dec review: payouts before setup show one Set up payouts button, no next payout or Withdraw now', async () => {
    const bal = { available_balance: '186.00', currency: 'INR', instant: { available: true },
      next_payout: { at: '2026-12-08T04:30:00Z', estimated_amount: '186.00', currency: 'INR' } };
    const answer = (ready: boolean) => async (p: string) => (p.startsWith('/driver/requirements/')
      ? { payout_method: { kind: 'bank', held_until: null, ready } }
      : p.startsWith('/driver/withdrawals/balance/') ? bal : newDriver(p));
    api.get.mockImplementation(answer(false));
    const { container } = page(<DriverPayouts />);
    await settle();
    const button = container.querySelector('[data-testid="setup-payouts"]');
    expect(button?.textContent).toBe('Set up payouts');
    expect(button?.getAttribute('href')).toContain('/driver/setup/payouts');
    expect(container.textContent).not.toContain('Next payout');
    expect(container.textContent).not.toContain('Withdraw now');
    cleanup();

    api.get.mockImplementation(answer(true));
    const ready = page(<DriverPayouts />);
    await settle();
    expect(ready.container.querySelector('[data-testid="setup-payouts"]')).toBeNull();
    expect(ready.container.textContent).toContain('Next payout');
  });
});

describe('2 Dec review: one honest payout step and the whole sum', () => {
  const today = { ...ZERO('today'), balance_before: '216.00', period_balance: '0.00', other_changes: '-30.00', balance_now: '186.00' };
  const answer = (setup: object) => async (p: string) => (p.startsWith('/driver/requirements/')
    ? { payout_method: { kind: 'upi', upi_masked: '••orpay', held_until: null, ready: false, setup } }
    : p.startsWith('/driver/earnings/period/?period=today') ? today
      : p.startsWith('/driver/withdrawals/balance/') ? { available_balance: '186.00', currency: 'INR' } : newDriver(p));
  const activation = { step: 'activation', method: 'UPI ••orpay', line: '', action: null, held_until: null };

  it('payouts: the step still missing and no button when there is nothing to do', async () => {
    api.get.mockImplementation(answer(activation));
    const { container } = page(<DriverPayouts />);
    await settle();
    expect(container.querySelector('[data-testid="payout-step"]')?.textContent)
      .toBe('UPI ••orpay added · payouts start once SaaradhiGo activates your payout account');
    expect(container.querySelector('[data-testid="setup-payouts"]')).toBeNull();
    expect(container.textContent).toContain('Waiting for payouts to start');   // nothing for the driver to do
    expect(container.textContent).not.toContain('Waiting for payout setup');
    expect(container.querySelector('[data-testid="waiting-sum"]')?.textContent)
      .toBe('Balance from before ₹216 + today ₹0 − payouts and fees ₹30 = ₹186');
    expect(container.textContent).not.toContain('collected ₹');
  });

  it('dashboard: the same step, not a link, and the whole sum under the waiting amount', async () => {
    api.get.mockImplementation(answer(activation));
    const { container } = page(<DriverDashboard />);
    await settle();
    const banner = container.querySelector('[data-testid="payout-setup-banner"]');
    expect(banner?.tagName).toBe('DIV');
    expect(container.querySelector('[data-testid="balance-label"]')?.textContent).toBe('Waiting for payouts to start');
    expect(banner?.textContent).toContain('payouts start once SaaradhiGo activates your payout account');
    expect(container.querySelector('[data-testid="waiting-sum"]')?.textContent).toContain('= ₹186');
    expect(container.textContent).not.toContain('Earned minus cash you collected');
  });
});

describe('1 Dec review: today as a sum', () => {
  it('You earned + Tolls paid back − Cash you collected = Today’s balance, then before and waiting', async () => {
    api.get.mockImplementation(async (p: string) => (p.startsWith('/driver/earnings/period/?period=today')
      ? { ...ZERO('today'), trips: 2, net: '1530.00', earned: '1530.00', cash_collected: '1614.00', tips_enabled: false,
          tolls_paid_back: '84.00', period_balance: '0.00', balance_before: '216.00', other_changes: '0.00', balance_now: '216.00' }
      : p.startsWith('/driver/withdrawals/balance/') ? { available_balance: '216.00', currency: 'INR' } : newDriver(p)));
    const { container } = page(<DriverDashboard />);
    await settle();
    const card = container.querySelector('[data-testid="today-sum"]');
    expect(card).not.toBeNull();
    const rows = [...card!.querySelectorAll('.pf-row')].map((r) => r.textContent);
    expect(rows).toEqual(['You earned₹1,530', 'Tolls paid back+ ₹84', 'Cash you collected− ₹1,614',
      "Today's balance₹0", 'Balance from before₹216', expect.stringMatching(/₹216$/)]);
  });
});
