/**
 * 2 Dec review: one honest payout step, the waiting amount's whole sum, and the market's today
 * (a Los Angeles browser at 19:00 on 1 Dec is already 2 Dec in India).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tabRange } from '@/components/area/driver/PeriodSwitcher';
import { consoleToday } from '@/lib/consoleToday';
import type { PeriodTotals } from './driver';
import { setMarketZone } from './format';
import { stepAction, stepLine, waitingSum, type PayoutSetup } from './payoutSetup';

const tr = (s: string) => s;
const step = (s: Partial<PayoutSetup>): PayoutSetup => ({ step: 'add', method: null, line: '', action: null, held_until: null, ...s });

describe('one payout step', () => {
  it('a typed UPI waiting for our payout account: the step, and no button', () => {
    const s = step({ step: 'activation', method: 'UPI ••orpay' });
    expect(stepLine(s, tr)).toBe('UPI ••orpay added · payouts start once SaaradhiGo activates your payout account');
    expect(stepAction(s, tr)).toBeNull();
  });
  it('a button only when the driver has something to do', () => {
    expect(stepAction(step({ step: 'add', action: 'Set up payouts' }), tr)).toBe('Set up payouts');
    expect(stepAction(step({ step: 'fix', method: 'Bank account ••1234', action: 'Fix payout details' }), tr)).toBe('Fix payout details');
    expect(stepAction(step({ step: 'verifying', method: 'UPI ••orpay' }), tr)).toBeNull();
  });
});

describe('the waiting amount is the whole sum', () => {
  const t = { currency: 'INR', balance_before: '216.00', period_balance: '0.00', other_changes: '-30.00', balance_now: '186.00' } as unknown as PeriodTotals;
  it('Balance from before + today − payouts and fees = what waits', () => {
    expect(waitingSum(t, tr, 'en-IN')).toBe('Balance from before ₹216 + today ₹0 − payouts and fees ₹30 = ₹186');
  });
  it('no fees line when nothing else moved', () => {
    expect(waitingSum({ ...t, other_changes: '0.00', balance_now: '216.00' }, tr, 'en-IN')).toBe('Balance from before ₹216 + today ₹0 = ₹216');
  });
});

describe("the market's today, never the browser's", () => {
  afterEach(() => { vi.useRealTimers(); setMarketZone('Asia/Kolkata'); });
  it('30 days ends on 2 Dec in India while Los Angeles is still on 1 Dec', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-02T03:00:00Z'));   // 1 Dec 19:00 in Los Angeles, 2 Dec 08:30 IST
    expect(tabRange('d30')).toEqual({ start: '2026-11-03', end: '2026-12-02' });
    expect(tabRange('d30', 'America/Boise')?.end).toBe('2026-12-01');
    expect(consoleToday(new Date('2026-12-02T03:00:00Z'), 'Asia/Kolkata')).toBe('2026-12-02');
  });
});
