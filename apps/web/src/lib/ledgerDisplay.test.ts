/** 2 Dec review: the ledger's whole-rupee figures always add up as shown. */
import { describe, expect, it } from 'vitest';
import { roundWhole, wholeRow, wholeTotals } from './ledgerDisplay';

describe('ledger figures add up as shown', () => {
  it('rounded one by one, −₹891.60 + ₹1,109.40 − ₹30 = ₹187.80 reads 187 against 188; derived it adds up', () => {
    const t = wholeTotals({ opening: -89160, debits: 3000, closing: 18780 });
    expect(t).toEqual({ opening: -89200, closing: 18800, debits: 3000, credits: 111000 });
  });

  it('opening + credits − debits = closing for any paise', () => {
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
    for (let i = 0; i < 2000; i += 1) {
      const opening = rnd(2_000_000) - 1_000_000;
      const credits = rnd(500_000);
      const debits = rnd(500_000);
      const t = wholeTotals({ opening, debits, closing: opening + credits - debits });
      expect(t.opening + t.credits - t.debits).toBe(t.closing);
      expect([t.opening, t.credits, t.debits, t.closing].every((v) => v % 100 === 0)).toBe(true);
    }
  });

  it('each row moves the shown balance before it to the shown balance on it', () => {
    let running = -89240;
    let shownBefore = roundWhole(running);
    for (const amount of [80330, -4040, 72760, 1, -1, 79850, -3000]) {
      running += amount;
      const row = wholeRow(amount, running);
      expect(shownBefore + row.amount).toBe(row.running);
      shownBefore = row.running;
    }
  });

  it('halves round away from zero, as the formatter does', () => {
    expect(roundWhole(50)).toBe(100);
    expect(roundWhole(-50)).toBe(-100);
    expect(roundWhole(49)).toBe(0);
  });
});
