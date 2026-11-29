/**
 * 29 Nov (review): on "Choose a ride" the rider sees the tolls and fees before booking. Each class
 * says "Includes ₹X tolls & fees", and choosing a class opens its price details (each toll, the
 * airport fee, the waiting terms, the total), also when no driver is nearby.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/ride/choose',
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => search,
}));
vi.mock('@/components/MapSurface', () => ({ default: () => null }));
vi.mock('@/lib/area/api', () => ({
  areaToken: async () => null, areaGet: async () => ({}), areaPost: async () => ({}), endAreaSession: async () => {},
}));

const TOLL = { code: 'outer-ring-road', version: 1, label: 'Outer Ring Road toll', amount: '42.00', on_behalf: true,
  note: 'Collected on behalf of the toll operator. Your driver pays it at the plaza.' };
const GATE = { code: 'airport-pickup-fee-rgia', version: 1, label: 'RGIA airport pickup fee', amount: '100.00', on_behalf: true,
  note: 'Collected on behalf of the airport. Your driver pays it at the gate.' };
let nearby = false;
let extras: Record<string, unknown>[] = [TOLL];
const quote = (type: string) => {
  const fare = type === 'sedan' ? 741 : 603;
  const ex = extras.reduce((t, x) => t + Number(x.amount), 0);
  return {
    estimated_fare: (fare + ex).toFixed(2), currency: 'INR', drivers_nearby: nearby, pickup_eta_min: nearby ? 4 : null,
    waiting_terms: { free_minutes: 3, per_minute_minor: 200, words: 'First 3 min of waiting free, then ₹2/min' },
    fare_lines: {
      currency: 'INR', lines: [{ label: 'Trip fare', amount: `${fare}.00` }], taxable: `${fare}.00`,
      tax: { label: 'GST', percent: '5', amount: '0.00', included: true }, extras, total: (fare + ex).toFixed(2),
      on_behalf_title: 'Collected on behalf of others',
    },
  };
};
vi.mock('@/lib/booking', async (orig) => ({
  ...(await orig<typeof import('@/lib/booking')>()),
  serviceabilityAt: async () => ({ serviceable: true, zone: { country: 'IN' }, vehicle_types: [{ type: 'mini' }, { type: 'sedan' }] }),
  routeBetween: async () => ({ distanceMeters: 34800, durationSeconds: 2280, distanceText: '34.8 km', durationText: '38 min', points: null }),
  quoteFare: async ({ vehicleType }: { vehicleType: string }) => quote(vehicleType),
}));

import { saveDraft } from '@/lib/area/rider';
import { RideChoose } from './RideChoose';

const wrap = (ui: React.ReactNode) => render(<LocaleProvider>{ui}</LocaleProvider>);

describe('choose a ride: tolls and fees before booking', () => {
  beforeEach(() => {
    nearby = false;
    extras = [TOLL];
    const id = saveDraft({
      from: { lat: 17.4435, lng: 78.3772, label: 'Mind Space, Madhapur, Hyderabad', short: 'Mind Space, Madhapur' },
      to: { lat: 17.2403, lng: 78.4294, label: 'Rajiv Gandhi International Airport (HYD), Shamshabad', short: 'RGIA (HYD)' },
    });
    search = new URLSearchParams({ d: id });
  });
  afterEach(() => { cleanup(); sessionStorage.clear(); });

  it('each class says what it includes, and the price details show with no driver nearby', async () => {
    wrap(<RideChoose guest />);
    expect((await screen.findByTestId('class-extras-mini')).textContent).toBe('Includes ₹42 tolls & fees');
    expect(screen.getByTestId('class-extras-sedan').textContent).toBe('Includes ₹42 tolls & fees');
    const details = screen.getByTestId('price-details');
    expect(details.hasAttribute('open')).toBe(true);
    expect(details.textContent).toContain('Price details · Mini');
    expect(details.textContent).toContain('Outer Ring Road toll');
    expect(details.textContent).toContain('Your driver pays it at the plaza.');
    expect(details.textContent).toContain('₹645');
    expect(screen.getByTestId('fare-waiting').textContent).toContain('first 3 min are free');
    expect(screen.queryByTestId('book')).toBeNull();

    fireEvent.click(screen.getByTestId('class-sedan'));
    expect(screen.getByTestId('class-sedan').getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('price-details').textContent).toContain('Price details · Sedan');
    expect(screen.getByTestId('price-details').textContent).toContain('₹783');
  });

  it('an airport pickup lists the toll and the gate fee, and Book carries the locked total', async () => {
    nearby = true;
    extras = [TOLL, GATE];
    wrap(<RideChoose guest />);
    expect((await screen.findByTestId('class-extras-sedan')).textContent).toBe('Includes ₹142 tolls & fees');
    fireEvent.click(screen.getByTestId('class-sedan'));
    const lines = within(screen.getByTestId('price-details')).getAllByTestId('fare-lines-on-behalf').map((x) => x.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain('RGIA airport pickup fee');
    expect(screen.getByTestId('book').textContent).toMatch(/Book Sedan · ₹883/);
  });

  it('a class with no tolls or fees says nothing extra', async () => {
    extras = [];
    wrap(<RideChoose guest />);
    await screen.findByTestId('class-mini');
    expect(screen.queryByTestId('class-extras-mini')).toBeNull();
  });
});
