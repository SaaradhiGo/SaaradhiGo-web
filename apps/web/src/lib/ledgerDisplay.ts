/**
 * Whole-rupee ledger figures that add up as shown (2 Dec review). Balances are rounded; a movement
 * is the difference of its rounded balances, so opening + credits − debits = closing on screen and
 * each row's amount moves the balance shown above it to the one shown on it. Display only.
 */

/** A minor amount rounded to whole units, halves away from zero (as `formatWhole` does). */
export function roundWhole(minor: number, unit = 100): number {
  const r = Math.floor((Math.abs(minor) + unit / 2) / unit) * unit;
  return minor < 0 ? -r : r;
}

/** Opening, credits, debits, closing as shown: credits derived so the four add up. */
export function wholeTotals(t: { opening: number; debits: number; closing: number }, unit = 100) {
  const opening = roundWhole(t.opening, unit);
  const closing = roundWhole(t.closing, unit);
  const debits = roundWhole(t.debits, unit);
  return { opening, closing, debits, credits: closing - opening + debits };
}

/** One row as shown: its balance rounded, its amount the step from the rounded balance before it. */
export function wholeRow(amount: number, running: number, unit = 100) {
  const shown = roundWhole(running, unit);
  return { running: shown, amount: shown - roundWhole(running - amount, unit) };
}
