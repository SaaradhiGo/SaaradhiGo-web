/**
 * Round 22 (owner): US waiting above the card hold is a second charge; the website receipt lists each
 * card charge under "Total charged", as the app receipt does.
 */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';
import { LegalProvider } from '@/components/sg/LegalProvider';
import { FareLinesList } from './FareLinesList';

afterEach(() => cleanup());

const US = {
  lines: [{ code: 'fare', label: 'Fare', amount: '28.07' }, { code: 'waiting', label: 'Waiting (4 min after 2 free)', amount: '1.20' }],
  taxable: null, tax: { label: 'Tax', percent: '0', amount: '0', included: true }, tax_shown: false,
  extras: [{ code: 'booking_fee', label: 'Booking fee', amount: '1.00' }],
  tip: null, total: '30.27', total_charged: '30.27', currency: 'USD',
};
const wrap = (el: React.ReactNode) => render(<LocaleProvider initialLanguage="en"><LegalProvider initialMarket="US" decided>{el}</LegalProvider></LocaleProvider>);

describe('card charges on the US website receipt', () => {
  it('lists each charge under the total when there were two', () => {
    wrap(<FareLinesList lines={{ ...US, charges: [
      { label: 'Charged at trip end', amount: '29.07' }, { label: 'Second charge: waiting', amount: '1.20' }] }} />);
    const labels = screen.getAllByRole('term').map((t) => t.textContent);
    const total = labels.indexOf('Total charged');
    expect(labels.slice(total)).toEqual(['Total charged', 'Charged at trip end', 'Second charge: waiting']);
    expect(screen.getByTestId('fare-lines').textContent).toContain('29.07');
  });

  it('shows no charge rows for a single charge', () => {
    wrap(<FareLinesList lines={US} />);
    expect(document.body.textContent).not.toContain('Second charge');
  });
});
