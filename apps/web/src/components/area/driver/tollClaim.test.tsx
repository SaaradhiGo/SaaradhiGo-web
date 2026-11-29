/**
 * Trip charges step 3 (29 Nov): the driver's trip shows the tolls paid back, outside the earning,
 * and a toll not in the fare is claimed within 48 hours with the receipt.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LocaleProvider } from '@/i18n/LocaleProvider';

const get = vi.fn();
const postForm = vi.fn();
vi.mock('@/lib/area/api', async (orig) => ({ ...(await orig<object>()), areaGet: (p: string) => get(p) }));
vi.mock('@/lib/api', async (orig) => {
  const o = await orig<typeof import('@/lib/api')>();
  return { ...o, publicApi: { ...o.publicApi, postForm: (...a: unknown[]) => postForm(...a) } };
});

import { TripDetail } from './TripDetail';

afterEach(() => { cleanup(); get.mockReset(); postForm.mockReset(); });

const ended = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
const trip = {
  id: 1388, status: 'completed', currency: 'INR', pickup_address: 'Mind Space, Madhapur', destination_address: 'RGIA (HYD)',
  requested_at: null, started_at: ended, completed_at: ended, distance_km: '34.4', duration_min: '38', ride_class: 'sedan',
  payment_method: 'upi', fare: '743.00', platform_fee: '116.00', platform_fee_refunded: null, tips: '0.00', earned: '627.00',
  cash_in_hand: null, rider: { first_name: 'QA', rating: null }, payment: 'settled', settled_at: ended, paid_out_at: null,
  tolls_fees_paid_back: '42.00', tolls_fees_remitted: null,
};
const ui = () => <LocaleProvider initialLanguage="en"><TripDetail id={1388} onClose={() => {}} /></LocaleProvider>;
const answer = (claims: unknown[] = []) => get.mockImplementation(async (p: string) => (p === '/driver/toll-claims/' ? { results: claims } : trip));

describe('a trip with a toll', () => {
  it('shows the toll paid back beside the earning, never inside it', async () => {
    answer();
    render(ui());
    const line = await screen.findByTestId('trip-tolls-paid-back');
    expect(line.textContent).toContain('Tolls and fees paid back');
    expect(line.textContent).toContain('Paid to your balance with this trip');
    expect(line.textContent).toContain('+₹42');
  });

  it('claims a toll not in the fare with the receipt', async () => {
    answer();
    postForm.mockResolvedValue({ id: 7, trip_id: 1388, plaza: 'Shamshabad plaza', amount: '65.00', status: 'submitted',
      status_words: 'Waiting for review', decision_reason: '' });
    render(ui());
    fireEvent.click(await screen.findByTestId('toll-claim-open'));
    fireEvent.change(screen.getByTestId('toll-claim-plaza'), { target: { value: 'Shamshabad plaza' } });
    fireEvent.change(screen.getByTestId('toll-claim-amount'), { target: { value: '65' } });
    fireEvent.change(screen.getByTestId('toll-claim-receipt'),
      { target: { files: [new File([new Uint8Array([137, 80, 78, 71])], 'toll.png', { type: 'image/png' })] } });
    fireEvent.click(screen.getByTestId('toll-claim-send'));
    await screen.findByTestId('toll-claim-sent');
    const [path, form] = postForm.mock.calls[0] as [string, FormData];
    expect(path).toBe('/driver/toll-claims/');
    expect([form.get('trip_id'), form.get('plaza'), form.get('amount')]).toEqual(['1388', 'Shamshabad plaza', '65']);
    expect((form.get('receipt') as File).name).toBe('toll.png');
  });

  it('asks for the receipt, and is not offered after 48 hours', async () => {
    answer();
    render(ui());
    fireEvent.click(await screen.findByTestId('toll-claim-open'));
    fireEvent.click(screen.getByTestId('toll-claim-send'));
    expect((await screen.findByRole('alert')).textContent).toBe('Name the toll, enter the amount and add the receipt.');
    cleanup();
    const old = new Date(Date.now() - 49 * 3600 * 1000).toISOString();
    get.mockImplementation(async (p: string) => (p === '/driver/toll-claims/' ? { results: [] } : { ...trip, completed_at: old }));
    render(ui());
    await waitFor(() => expect(screen.getByTestId('toll-claims')).toBeTruthy());
    expect(screen.queryByTestId('toll-claim-open')).toBeNull();
  });

  it('shows a claim that was not paid, with the reason', async () => {
    answer([{ id: 8, trip_id: 1388, plaza: 'ORR', amount: '42.00', status: 'rejected', status_words: 'Not paid',
      decision_reason: 'This toll was in the fare' }]);
    render(ui());
    expect((await screen.findByTestId('toll-claim-8')).textContent).toContain('Not paid: This toll was in the fare');
  });
});
