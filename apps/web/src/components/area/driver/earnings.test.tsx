/**
 * Gate: the earnings screen adds up (owner, 8 Nov; v2 on 10 Nov). Fares - platform fee + tips =
 * you earned, for the period shown, and each month row carries the ledger's own figure.
 * Rendered from ledger-shaped responses, read back from the DOM.
 */
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { earningsLines, type PeriodTotals } from '@/lib/area/driver';
import { DriverEarnings } from './DriverEarnings';

vi.mock('next/navigation', () => ({
  usePathname: () => '/driver/earnings',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const TODAY: PeriodTotals = {
  period: 'today', start: '2026-11-08', end: '2026-11-08', timezone: 'Asia/Kolkata', currency: 'INR',
  trips: 12, gross: '1420.00', commission: '213.00', net: '1207.00', cash_collected: '860.00', unresolved_trips: 0,
};
const OCTOBER = {
  period: 'month', start: '2026-10-01', end: '2026-10-31', timezone: 'Asia/Kolkata', currency: 'INR', today: '2026-11-10',
  joined: '2026-10-02', has_prev: false, has_next: true, prev: '2026-09-01', next: '2026-11-01',
  summary: { trips: 298, days_driven: 26, fares: '33995.50', avg_fare: '114.08', commission: '0.00', daily_fee: '2975.00',
    platform_fee: '2975.00', tips: '820.00', tip_riders: 41, earned: '34815.50', after_fees: '31840.50', paid_to_bank: '18612.00', payouts: 6,
    cash_collected: '13228.50', unresolved_trips: 0, fee_note: 'Capped at ₹149 a day', tips_enabled: true },
  chart: { unit: 'day', bars: [{ key: '2026-10-01', earned: '1200.00', trips: 11 }, { key: '2026-10-02', earned: '0.00', trips: 0 }] },
};

// 2 Dec review: a daily-plan month with no tips, where trip fares read the same as "You earned" (paise apart).
const mode = { daily: false };
const DAILY = { ...OCTOBER, summary: { ...OCTOBER.summary, fares: '33995.40', tips: '0.00', earned: '33995.20', after_fees: '31020.20', tips_enabled: false } };

vi.mock('@/lib/area/api', () => ({
  areaToken: async () => 't',
  areaPost: async () => ({}),
  areaGet: async (path: string) => {
    if (path.startsWith('/driver/earnings/history/')) return mode.daily ? DAILY : OCTOBER;
    if (path.startsWith('/driver/earnings/statement/')) {
      return { summary: { ...DAILY.summary, month: '2026-10', so_far: false, paid_to_bank: '0.00' }, currency: 'INR',
        trips: [{ at: '2026-10-01T10:01:00+05:30', trip_id: 14012, trip_ref: 'HYD-7K2M', method: 'cash', fare: '300.00', fee: '0.00', earned: '300.00' }],
        payouts: [{ at: '2026-10-09T10:00:00+05:30', amount: '186.00' }],
        // 8 Dec: the 1 Oct fee is taken on 2 Oct (2 Oct in every time zone here); the sheet dates it 1 Oct.
        fees: mode.daily ? [{ at: '2026-10-02T23:00:00+05:30', day: '2026-10-01', amount: '49.00', note: '1 Oct: daily pass ₹49' }] : [],
        month: '2026-10', start: '2026-10-01', end: '2026-10-31', driver: 'Srinu', phone_masked: '', pan_masked: null, city: '', country: 'IN',
        number: 'S-1', produced_on: '2026-11-01', company: { name: '', address: '', gstin: '' }, tips_enabled: false };
    }
    if (path.startsWith('/driver/earnings/months/') && mode.daily) {
      return { currency: 'INR', joined: '2026-10', months: [
        { month: '2026-10', so_far: false, trips: 298, fares: '33995.40', platform_fee: '2975.00', tips: '0.00', earned: '33995.20', after_fees: '31020.20' },
      ] };
    }
    if (path.startsWith('/driver/earnings/months/')) {
      return { currency: 'INR', joined: '2026-10', months: [
        { month: '2026-11', so_far: true, trips: 84, fares: '9412.00', platform_fee: '1043.00', tips: '210.00', earned: '9622.00', after_fees: '8579.00' },
        { month: '2026-10', so_far: false, trips: 298, fares: '33995.50', platform_fee: '2975.00', tips: '820.00', earned: '34815.50', after_fees: '31840.50' },
      ] };
    }
    if (path.startsWith('/driver/driver/profile/')) return { status: 'off' };
    if (path === '/auth/profile/') return { id: 1, full_name: 'Srinu', market_country: 'IN' };
    return {};
  },
}));

const amount = (s: string) => Number(s.replace(/[^\d.]/g, ''));

describe('earnings', () => {
  it('fares minus commission is what the ledger says was earned', () => {
    const l = earningsLines(TODAY);
    expect(l.addsUp).toBe(true);
    expect(l.fares - l.commission).toBeCloseTo(l.earned, 2);
    expect(earningsLines({ ...TODAY, net: '1300.00' }).addsUp).toBe(false);
  });

  it('the cards add up, the label is the month, the past stops at joining, and every month is listed', async () => {
    const { container } = render(<LocaleProvider><DriverEarnings /></LocaleProvider>);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    const stat = (label: string) => amount(container.querySelector(`[data-stat="${label}"]`)?.textContent ?? '');
    // 2 Dec review: "You earned" is before the daily platform fees; "After platform fees" takes them off.
    expect(container.querySelector('[data-stat="You earned"]')?.textContent).toBe('₹34,816');
    expect(container.textContent).toContain('After platform fees ₹31,841');
    expect(stat('You earned') - stat('Platform fee')).toBeCloseTo(31841, 0);   // whole rupees on screen
    // 23 Nov: the shared presets; Earnings opens on the last 30 days.
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('30 days');
    const rows = [...container.querySelectorAll('[data-month]')].map((r) => r.getAttribute('data-month'));
    expect(rows).toEqual(['2026-11', '2026-10']);
    expect(container.querySelector('[data-month="2026-11"]')?.textContent).toContain('(so far)');
    expect(container.querySelector('[data-month="2026-10"] [data-earned]')?.getAttribute('data-earned')).toBe('34815.50');
    expect(container.querySelector('[data-month="2026-10"] [data-after-fees]')?.getAttribute('data-after-fees')).toBe('31840.50');
    expect(container.textContent).not.toMatch(/[−-]\s?₹0(?!\d)/);
    expect(container.textContent).toContain('6 payouts · rest in cash');
  });

  it('reads You earned, Platform fee, After platform fees, with no Trip fares where it repeats You earned', async () => {
    mode.daily = true;
    const { container, getAllByText } = render(<LocaleProvider><DriverEarnings /></LocaleProvider>);
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(container.querySelector('[data-stat="Trip fares"]')).toBeNull();
    const head = [...container.querySelectorAll('.er-ghead > span')].map((e) => e.textContent);
    expect(head).toEqual(['Month', 'Trips', 'You earned', 'Platform fee', 'After platform fees', 'Statement']);
    const card = container.querySelector('[data-card-month="2026-10"]')?.textContent ?? '';
    expect(card).not.toContain('Fares');
    expect(card.indexOf('You earned')).toBeLessThan(card.indexOf('Platform fee'));
    expect(card.indexOf('Platform fee')).toBeLessThan(card.indexOf('After platform fees'));
    // The statement sheet: the same order, the fee as a deduction, no Trip fares.
    await act(async () => { fireEvent.click(getAllByText('View')[0]); await new Promise((r) => setTimeout(r, 30)); });
    const sheet = container.ownerDocument.querySelector('[data-testid="statement-sheet"]')?.textContent ?? '';
    expect(sheet).toMatch(/You earned₹33,995Platform fee−[^₹\d]*₹2,975After platform fees₹31,020/);
    expect(sheet).not.toContain('Trip fares');
    const fee = container.ownerDocument.querySelector('[data-testid="statement-fee"]')?.textContent ?? '';
    expect(fee).toMatch(/(^|\D)1\s+Oct/);
    expect(fee).not.toMatch(/(^|\D)2\s+Oct/);
    expect(fee).toContain('−₹49');
    // 8 Dec review: the day once, the trip by its reference, dates in words.
    // The year shows once 1 Oct 2026 is not in the current year (failed from 1 Jan 2027).
    expect(fee).toMatch(/1 Oct(, 2026)?: daily pass ₹49/);
    expect(fee.match(/1\s+Oct/g)).toHaveLength(1);
    expect(sheet).toContain('1 Oct 2026 · HYD-7K2M');
    expect(sheet).not.toContain('#14012');
    expect(sheet).toContain('9 Oct 2026');
    expect(sheet).toContain('1 Oct 2026 – 31 Oct 2026');
    mode.daily = false;
  });
});
