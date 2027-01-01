/**
 * Releasing a payout as the sole Super Admin (owner, 2026-11-03).
 *
 * After "Ask to release", when the server says the new request can be
 * self-approved, the same drawer offers "Approve now" with a required reason,
 * so a release takes three clicks. When it cannot, the drawer closes on the
 * usual "sent for approval" notice.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminAccess } from '@/lib/adminScope';
import { TOKEN_KEY } from '@/lib/api';
import PayoutsPage from './page';

const router = { replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() };
const params = new URLSearchParams('');
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => params,
  usePathname: () => '/ops/finance/payouts',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) {
    return <a href={href} {...rest}>{children}</a>;
  },
}));
const ACCESS = { permissions: ['finance.read', 'finance.payout', 'report.read'], roles: [], scopes: [], access_model: 'assignments' } as unknown as AdminAccess;
vi.mock('@/lib/adminScope', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/adminScope')>();
  return { ...original, useAdminAccess: () => ACCESS, withScope: (p: string) => p };
});

const ROW = {
  id: 31, public_ref: 'PO-HYD-M3XA', driver_id: 18, driver_name: 'Ravi Kumar', city: { code: 'IN-TG-HYD', name: 'Hyderabad' },
  amount_minor: 125050, currency: 'INR', status: 'pending', status_label: 'Waiting', payout_method: 'upi',
  upi_id: 'r***@upi', bank_account: null, payout_reference: null, failure_count: 0, failure_reason: null,
  requested_at: '2026-11-03T04:00:00Z', processed_at: null, age_seconds: 600,
};

function routeFetch(request: Record<string, unknown>, detail: Record<string, unknown> = {}) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    const path = new URL(String(url).split('?to=').pop()!, 'http://x').pathname;
    let data: unknown = { count: 0, results: [] };
    if (init?.method === 'POST' && path.endsWith('/payouts/31/approve/')) {
      data = { approval_request: { id: 9, status: 'requested' } };
    } else if (init?.method === 'POST' && path.endsWith('/approvals/admin/requests/9/approve/')) {
      data = { ...request, status: 'executed' };
    } else if (path.endsWith('/approvals/admin/requests/9/')) {
      data = request;
    } else if (path.endsWith('/payments/admin/payouts/31/')) {
      data = { ...ROW, transactions: [], history: [], driver_phone: '', ...detail };
    } else if (path.endsWith('/payments/admin/payouts/')) {
      data = { count: 1, results: [ROW], tabs: [] };
    }
    return { ok: true, status: 200, json: async () => ({ status: 'success', data }) };
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

async function askToRelease() {
  render(<PayoutsPage />);
  fireEvent.click(await screen.findByText('PO-HYD-M3XA'));
  const record = await screen.findByRole('complementary', { name: 'Payout' });
  fireEvent.click(within(record).getByRole('button', { name: 'Ask to release…' }));
  fireEvent.click(within(record).getByRole('button', { name: /^Ask to release ₹/ }));
  return record;
}

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = 'sg-staff-in=1; path=/';
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('payout release by the sole Super Admin', () => {
  it('offers Approve now, needs a reason, and releases through the request', async () => {
    const fetchMock = routeFetch({ id: 9, status: 'requested', can_decide: true, self_approval: true, blockers: [] });
    const record = await askToRelease();
    const approveNow = await within(record).findByRole('button', { name: 'Approve now' });
    expect(within(record).getByText(/recorded as self-approved/)).toBeTruthy();
    expect((approveNow as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(record).getByLabelText('Reason (required)'), { target: { value: 'Weekly payout, checked.' } });
    expect((approveNow as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(approveNow);
    await waitFor(() => {
      const call = fetchMock.mock.calls.find((c) => String(c[0]).endsWith('/approvals/admin/requests/9/approve/'));
      expect(call).toBeTruthy();
      expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({ reason: 'Weekly payout, checked.' });
    });
    expect(await screen.findByText(/Recorded as self-approved\./)).toBeTruthy();
  });

  it('closes on "sent for approval" when the request cannot be self-approved', async () => {
    routeFetch({ id: 9, status: 'requested', can_decide: false, self_approval: false, blockers: [] });
    await askToRelease();
    expect(await screen.findByText(/Nothing is released until a second finance admin decides it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve now' })).toBeNull();
  });

  it('lets a second checker approve a request raised by someone else', async () => {
    const fetchMock = routeFetch({ id: 9, status: 'requested', can_decide: true, self_approval: false, blockers: [] });
    const record = await askToRelease();
    const approveNow = await within(record).findByRole('button', { name: 'Approve now' });
    expect((approveNow as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(approveNow);
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).endsWith('/approvals/admin/requests/9/approve/'))).toBe(true));
    expect(await screen.findByText(/The request was approved/)).toBeTruthy();
  });

  it('does not offer Approve now for a blocked request', async () => {
    routeFetch({ id: 9, status: 'requested', can_decide: true, self_approval: true, blockers: ['No payout details on file for D-18'] });
    await askToRelease();
    expect(await screen.findByText(/Nothing is released until a second finance admin decides it/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve now' })).toBeNull();
  });

  it('says why an open request cannot be approved when the payout is opened', async () => {
    routeFetch({ id: 9, status: 'requested', can_decide: true, self_approval: false, blockers: ['No payout details on file for D-18'] },
      { approval: { id: 9, status: 'requested', requested_at: '2026-11-03T05:30:00Z', expires_at: '2026-11-10T05:30:00Z', decided_at: null, maker: { id: 49, label: 'QA Finance', role: 'finance_admin' }, checker: null } });
    render(<PayoutsPage />);
    fireEvent.click(await screen.findByText('PO-HYD-M3XA'));
    expect(await screen.findByText(/cannot be approved yet: No payout details on file for D-18/)).toBeTruthy();
    expect(screen.queryByText(/Waiting for a second finance admin/)).toBeNull();
  });
});

describe('a US payout (round 20)', () => {
  it('shows Stripe, never "Missing" or "No UPI on file"', async () => {
    const US = { ...ROW, id: 5, public_ref: 'PO-TV-TEST', city: { code: 'US-ID-TV', name: 'Treasure Valley' },
      amount_minor: 2530, currency: 'USD', status: 'completed', status_label: 'Paid', upi_id: null };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = new URL(String(url).split('?to=').pop()!, 'http://x').pathname;
      let data: unknown = { count: 0, results: [] };
      if (path.endsWith('/payments/admin/payouts/5/')) data = { ...US, transactions: [], history: [], driver_phone: '' };
      else if (path.endsWith('/payments/admin/payouts/')) data = { count: 1, results: [US], tabs: [] };
      return { ok: true, status: 200, json: async () => ({ status: 'success', data }) };
    }));
    render(<PayoutsPage />);
    fireEvent.click(await screen.findByText('PO-TV-TEST'));
    const record = await screen.findByRole('complementary', { name: 'Payout' });
    expect(within(record).getByText("Stripe (the driver's connected account)")).toBeTruthy();
    expect(screen.queryByText('No UPI on file')).toBeNull();
    expect(screen.queryByText('Missing')).toBeNull();
  });
});

describe('re-checking a US payout with Stripe (round 21)', () => {
  it('posts the re-check and says what Stripe said', async () => {
    const US = { ...ROW, id: 5, public_ref: 'PO-TV-TEST', city: { code: 'US-ID-TV', name: 'Treasure Valley' },
      amount_minor: 2530, currency: 'USD', status: 'completed', status_label: 'Paid', upi_id: null };
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      const path = new URL(String(url).split('?to=').pop()!, 'http://x').pathname;
      let data: unknown = { count: 0, results: [] };
      if (init?.method === 'POST') { posts.push(path); data = { outcome: 'still_paid', withdrawal: US }; }
      else if (path.endsWith('/payments/admin/payouts/5/')) data = { ...US, transactions: [], history: [], driver_phone: '' };
      else if (path.endsWith('/payments/admin/payouts/')) data = { count: 1, results: [US], tabs: [] };
      return { ok: true, status: 200, json: async () => ({ status: 'success', data }) };
    }));
    render(<PayoutsPage />);
    fireEvent.click(await screen.findByText('PO-TV-TEST'));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-check with Stripe' }));
    expect(await screen.findByText('Stripe confirms the transfer. Still paid; nothing changed.')).toBeTruthy();
    expect(posts.some((p) => p.endsWith('/payments/admin/payouts/5/recheck/'))).toBe(true);
  });

  it('is not offered for an India payout', async () => {
    const IN = { ...ROW, status: 'completed', status_label: 'Paid' };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const path = new URL(String(url).split('?to=').pop()!, 'http://x').pathname;
      let data: unknown = { count: 0, results: [] };
      if (path.endsWith('/payments/admin/payouts/31/')) data = { ...IN, transactions: [], history: [], driver_phone: '' };
      else if (path.endsWith('/payments/admin/payouts/')) data = { count: 1, results: [IN], tabs: [] };
      return { ok: true, status: 200, json: async () => ({ status: 'success', data }) };
    }));
    render(<PayoutsPage />);
    fireEvent.click(await screen.findByText('PO-HYD-M3XA'));
    await screen.findByRole('complementary', { name: 'Payout' });
    expect(screen.queryByRole('button', { name: 'Re-check with Stripe' })).toBeNull();
  });
});
