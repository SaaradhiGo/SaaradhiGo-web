import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, ENGAGEMENTS, OWNERS, SHIFTS, SHORTFALLS, VEHICLES, routeFetch } from '../testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ id: '1' }),
  useSearchParams: () => new URLSearchParams('day=2026-12-10'),
  usePathname: () => '/ops/fleet',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => ACCESS, getCachedAccess: () => ACCESS }));

beforeEach(() => { document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('fleet vehicles', () => {
  it('lists cars with document state and opens the documents with dates as day month year', async () => {
    routeFetch({ '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    fireEvent.click(await screen.findByText('TS09EV0001'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('30 Nov 2027')).toBeTruthy();
    expect(within(dialog).getByText('5 Jan 2020')).toBeTruthy();
    expect(within(dialog).getByText(/Expired \d+ days ago/)).toBeTruthy();
  });

  it('approves a car only with a reason', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/owners/': OWNERS }, VEHICLES[0]);
    render(<Page />);
    fireEvent.click(await screen.findByText('TS09EV0001'));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Papers checked in person' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Approve' }).at(-1)!);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes('/vehicles/10/approval/') && String(i?.body).includes('"approval_status":"approved"'))).toBe(true));
  });
});
