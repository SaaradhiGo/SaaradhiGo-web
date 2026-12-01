import { describe, expect, it } from 'vitest';
import { formatExact, formatFare, oneLine } from './money';

describe('formatExact', () => {
  it('keeps paise only when there are any', () => {
    expect(formatExact('1151.29', 'INR')).toBe('₹1,151.29');
    expect(formatExact('185.00', 'INR')).toBe('₹185');
    expect(formatExact('978.6', 'INR')).toBe('₹978.60');
  });

  it('puts the sign before the symbol', () => {
    expect(formatExact('-49.32', 'INR')).toBe(oneLine('-₹49.32'));
  });

  it('says nothing rather than zero when there is no amount', () => {
    expect(formatExact(null, 'INR')).toBeNull();
    expect(formatExact('', 'INR')).toBeNull();
    expect(formatExact('abc', 'INR')).toBeNull();
  });
});

describe('summaries stay whole', () => {
  it('rounds a summary half up to the rupee', () => {
    expect(formatFare('363.73', 'INR')).toBe('₹364');
    expect(formatFare('978.6', 'INR')).toBe('₹979');
  });
});

describe('distanceInMarketUnit (15 Nov: a US trip in miles)', () => {
  it('gives miles for a USD trip and km otherwise', async () => {
    const { distanceInMarketUnit } = await import('./money');
    expect(distanceInMarketUnit('0.8', 'USD')).toEqual({ value: '0.5', unit: 'mi' });
    expect(distanceInMarketUnit('0.8', 'INR')).toEqual({ value: '0.8', unit: 'km' });
    expect(distanceInMarketUnit(null, 'USD')).toBeNull();
  });
  it('keeps one decimal at any length, as the apps and the receipt do (1 Dec review)', async () => {
    const { distanceInMarketUnit } = await import('./money');
    expect(distanceInMarketUnit('35.18', 'INR')).toEqual({ value: '35.2', unit: 'km' });
  });
});

describe('oneLine (15 Nov: a phone receipt split the minus from $29.58)', () => {
  it('joins the sign to the amount and uses no-break spaces', () => {
    expect(oneLine('−$29.58')).toBe('−\u2060$29.58');
    expect(oneLine('− ₹45.50')).toBe('−\u2060\u00A0₹45.50');
    expect(oneLine('US$ 5')).not.toMatch(/ /);
  });
});
