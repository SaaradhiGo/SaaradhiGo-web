/**
 * Toll claims (step 3, 29 Nov): an operator opens a claim, sees the receipt and the tolls already in
 * the fare, and sends it for a second person's approval with a reason.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const get = vi.fn();
const post = vi.fn();
const openFile = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => '/ops/finance/toll-claims', useRouter: () => ({ push: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/api', async (orig) => {
  const o = await orig<typeof import('@/lib/api')>();
  return { ...o, openApiFile: (p: string) => openFile(p), api: { ...o.api, get: (p: string) => get(p), post: (p: string, b: unknown) => post(p, b) } };
});

import TollClaimsPage from './page';

afterEach(() => { cleanup(); get.mockReset(); post.mockReset(); openFile.mockReset(); });

const claim = {
  id: 5, trip_id: 1388, trip_ref: 'HYD-261129-K7Q4', driver_id: 65, driver_name: 'QA Setup Driver', plaza: 'Shamshabad plaza (NH 44)', note: '',
  amount: '65.00', currency: 'INR', status: 'submitted', status_words: 'Waiting for review', decision_reason: '',
  created_at: '2026-11-29T07:00:00Z', decided_at: null, approval_request_id: null,
  in_fare: ['Toll: Outer Ring Road 42.00'],
};

describe('toll claims queue', () => {
  it('sends a claim for approval with a reason', async () => {
    get.mockResolvedValue({ results: [claim] });
    post.mockResolvedValue({ ...claim, status: 'sent_for_approval', status_words: 'Waiting for a second approval', approval_request_id: 41 });
    render(<TollClaimsPage />);
    fireEvent.click(await screen.findByText('Shamshabad plaza (NH 44)'));
    expect(screen.getByText('Toll: Outer Ring Road 42.00')).toBeTruthy();
    const send = screen.getByTestId('toll-claim-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByTestId('toll-claim-reason'), { target: { value: 'Receipt matches NH 44 plaza' } });
    fireEvent.click(send);
    expect(await screen.findByText(/Sent for approval\. A second person approves it on Approvals\./)).toBeTruthy();
    expect(post).toHaveBeenCalledWith('/driver/admin/toll-claims/5/send/', { reason: 'Receipt matches NH 44 plaza' });
  });

  it('opens the receipt photo through the API, never a storage link', async () => {
    get.mockResolvedValue({ results: [claim] });
    openFile.mockResolvedValue(undefined);
    render(<TollClaimsPage />);
    fireEvent.click(await screen.findByText('Shamshabad plaza (NH 44)'));
    fireEvent.click(screen.getByText(/receipt/i, { selector: 'button' }));
    await waitFor(() => expect(openFile).toHaveBeenCalledWith('/driver/admin/toll-claims/5/receipt/'));
    expect(get).not.toHaveBeenCalledWith('/driver/admin/toll-claims/5/receipt/');
  });
});
