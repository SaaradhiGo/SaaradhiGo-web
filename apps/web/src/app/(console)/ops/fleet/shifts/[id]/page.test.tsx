import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, CASH_PENDING, OWNERS, SHIFTS, TRIPS, routeFetch } from '../../testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ id: '9' }),
  useSearchParams: () => new URLSearchParams('day=2026-12-10'),
  usePathname: () => '/ops/fleet',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
const held = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => held.current, getCachedAccess: () => held.current }));

beforeEach(() => { held.current = ACCESS; document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

const DETAIL = { ...SHIFTS[0], trips: TRIPS };
const RECEIVED = { ...CASH_PENDING, received_minor: 100000, state: 'short', pending_shortfall_minor: 50000, received_by: 'Meera Rao', received_at: '2026-12-10T13:00:00Z' };
const withCash = (cash: unknown) => ({ ...DETAIL, handovers: [DETAIL.handovers[0], { ...DETAIL.handovers[1], cash }] });

describe('shift handover record', () => {
  it('puts check-out and check-in side by side with capitalised photo labels and the trips table', async () => {
    routeFetch({ '/fleet/admin/shifts/9/': DETAIL, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect(await screen.findByRole('heading', { name: 'Check-out' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Check-in' })).toBeTruthy();
    expect(screen.getByText('Scratch on left door')).toBeTruthy();
    expect(screen.getByText('180 km driven')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Front' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Damage/ })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'T-881230' }).getAttribute('href')).toBe('/ops/trips/881230');
    expect(screen.getByText('₹450')).toBeTruthy();
  });

  it('shows the cash panel: not yet received, with the confirm form for fleet.cash_confirm', async () => {
    routeFetch({ '/fleet/admin/shifts/9/': DETAIL, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect(await screen.findByText('Not yet received')).toBeTruthy();
    expect(screen.getByText('Driver says handed over')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Confirm cash received' })).toBeTruthy();
  });

  it('has no confirm form without fleet.cash_confirm', async () => {
    held.current = { ...ACCESS, permissions: ['fleet.read'] };
    routeFetch({ '/fleet/admin/shifts/9/': DETAIL, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    await screen.findByText('Not yet received');
    expect(screen.queryByRole('button', { name: 'Confirm cash received' })).toBeNull();
  });

  it('confirms in two steps, converts rupees to minor units and shows who received it', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/shifts/9/': DETAIL, '/fleet/admin/owners/': OWNERS }, withCash(RECEIVED));
    render(<Page />);
    fireEvent.change(await screen.findByLabelText('Cash received (in rupees)'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cash received' }));
    expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'POST')).toBe(false);
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, I received it' }));
    expect(await screen.findByText(/Received ₹1,000 by Meera Rao/)).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes('/shifts/9/cash/') && String(i?.body).includes('"received_minor":100000'))).toBe(true);
  });

  it('says a refusal in plain words', async () => {
    routeFetch({ '/fleet/admin/shifts/9/': DETAIL, '/fleet/admin/owners/': OWNERS }, {}, { code: 'CASH_SELF_CONFIRM', message: 'raw' });
    render(<Page />);
    fireEvent.change(await screen.findByLabelText('Cash received (in rupees)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm cash received' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Yes, I received it' }));
    expect((await screen.findByRole('alert')).textContent).toContain('cannot confirm cash that you handed over yourself');
  });
});
