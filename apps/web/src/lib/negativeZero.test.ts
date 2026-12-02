/** 2 Dec review: ₹0, never "−₹0" or "+₹0", in every money formatter, whatever rounds to nothing. */
import { describe, expect, it } from 'vitest';
import { addition, deduction, money } from '@/lib/area/format';
import { fareDigits, formatExact } from '@/lib/money';
import { formatWhole } from '@/lib/trips';

const noSign = (s: string | null) => expect(s ?? '').not.toMatch(/^[−\-+]|[−\-+]\s?₹?0$/);

describe('negative and positive zero', () => {
  it('a fee that rounds to nothing is ₹0, plain', () => {
    const d = deduction('0.40', 'INR', 'en-IN');
    expect(d.red).toBe(false);
    noSign(d.text);
    expect(d.text).toMatch(/₹0$/);
    expect(deduction('30.00', 'INR', 'en-IN').text).toContain('₹30');
  });
  it('every formatter', () => {
    noSign(addition('0.30', 'INR', 'en-IN'));
    noSign(money('-0.4', 'INR', 'en-IN'));
    noSign(fareDigits('-0.4'));
    noSign(formatExact('-0.001', 'INR'));
    noSign(formatWhole(-40, 'INR'));
    noSign(formatWhole(40, 'INR', { signed: true }));
  });
});
