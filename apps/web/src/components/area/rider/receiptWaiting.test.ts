/** 29 Nov (review): the receipt summary's change says what it is: "+₹4 waiting (2 min past 3 free)". */
import { describe, expect, it } from 'vitest';
import { changeWhy, waitingChange } from './RiderReceipt';

const tr = (s: string) => s;
const lines = [
  { code: 'base', label: 'Base fare', amount: '60.00' },
  { code: 'waiting', label: 'Waiting (2 min after 3 free)', amount: '4.00' },
];

describe('receipt change words', () => {
  it('reads the waiting line', () => {
    expect(waitingChange(lines)).toEqual({ amount: 4, minutes: 2, free: 3 });
    expect(waitingChange([lines[0]])).toBeNull();
  });
  it('names waiting when it is the whole change', () => {
    expect(changeWhy(4, waitingChange(lines), tr, 'INR', 'en')).toBe(' waiting (2 min past 3 free)');
  });
  it('says what part is waiting when something else changed too', () => {
    expect(changeWhy(10, waitingChange(lines), tr, 'INR', 'en')).toBe(' · includes ₹4 waiting (2 min past 3 free)');
  });
  it('adds nothing without a waiting line', () => {
    expect(changeWhy(4, null, tr, 'INR', 'en')).toBe('');
  });
});
