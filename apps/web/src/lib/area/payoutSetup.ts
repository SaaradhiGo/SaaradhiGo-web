/**
 * Payout setup as one honest state (2 Dec review): the server names the one step still missing
 * (payout_setup.py); every screen shows that step, and a button only when the driver has
 * something to do. Also the waiting amount's real sum, never a partial one.
 */
import type { PeriodTotals } from './driver';
import { money } from './format';

export type PayoutStep = 'add' | 'finish' | 'fix' | 'verifying' | 'activation' | 'held' | 'ready';
export type PayoutSetup = {
  step: PayoutStep; method: string | null; line: string; action: string | null; held_until: string | null;
};

const WORDS: Record<PayoutStep, string> = {
  add: 'Add a bank account or UPI ID to get paid.',
  finish: 'Finish your Stripe setup to get paid.',
  fix: '{method}: we could not verify it. Check the details.',
  verifying: '{method} added · verification pending',
  activation: '{method} added · payouts start once SaaradhiGo activates your payout account',
  held: '{method} · payouts paused for 24 hours after your change',
  ready: '{method} · payouts on',
};

/** The step's sentence in the reader's language ("UPI ••orpay added · verification pending"). */
export function stepLine(s: PayoutSetup, tr: (e: string) => string): string {
  return tr(WORDS[s.step] ?? s.line).replace('{method}', s.method ?? '');
}

/** The button's words, only when the driver has something to do. */
export function stepAction(s: PayoutSetup | null | undefined, tr: (e: string) => string): string | null {
  return s?.action ? tr(s.action) : null;
}

/**
 * The balance card's label while payouts are off (2 Dec review): "Waiting for payout setup" only
 * when the driver still has a step to take; otherwise "Waiting for payouts to start".
 */
export function waitingLabel(s: PayoutSetup | null | undefined, tr: (e: string) => string): string {
  return tr(!s || s.action ? 'Waiting for payout setup' : 'Waiting for payouts to start');
}

/**
 * "Balance from before ₹216 + today ₹0 − payouts and fees ₹30 = ₹186": the same lines as the sum
 * card, so the waiting amount is explained whole. Null without the ledger lines.
 */
export function waitingSum(t: PeriodTotals | null | undefined, tr: (e: string) => string, locale: string): string | null {
  if (!t || t.balance_before == null || t.period_balance == null || t.balance_now == null) return null;
  const m = (v: string | number) => money(Math.abs(Number(v)), t.currency, locale) ?? '';
  const today = Number(t.period_balance);
  const other = Number(t.other_changes ?? 0);
  const parts = [
    tr('Balance from before {amount}').replace('{amount}', m(t.balance_before)),
    `${today < 0 ? '−' : '+'} ${tr('today {amount}').replace('{amount}', m(today))}`,
    ...(other ? [`${other < 0 ? '−' : '+'} ${tr('payouts and fees {amount}').replace('{amount}', m(other))}`] : []),
  ];
  return `${parts.join(' ')} = ${m(t.balance_now)}`;
}
