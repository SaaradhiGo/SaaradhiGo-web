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

describe('fleet shortfalls', () => {
  it('sends a decision for a second approver and links to Approvals', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/shortfalls/': SHORTFALLS, '/fleet/admin/owners/': OWNERS }, { approval_request: { id: 31 }, state: 'pending_approval' });
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Waive' }));
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Driver paid next day' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    const link = await screen.findByRole('link', { name: 'Open the approval request' });
    expect(link.getAttribute('href')).toBe('/ops/approvals?id=31');
    expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes('/shortfalls/3/decide/') && String(i?.body).includes('"decision":"waive"'))).toBe(true);
  });

  it('labels a cleared shortfall in words', async () => {
    routeFetch({ '/fleet/admin/shortfalls/': SHORTFALLS, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    await screen.findByText('₹500');
    fireEvent.click(screen.getByRole('button', { name: 'Decided' }));
    expect(await screen.findByText('Cleared (received in full)')).toBeTruthy();
  });

  it('lists decided ones under Decided', async () => {
    routeFetch({ '/fleet/admin/shortfalls/': SHORTFALLS, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    await screen.findByText('₹500');
    fireEvent.click(screen.getByRole('button', { name: 'Decided' }));
    expect(await screen.findByText('₹200')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'View approval' }).getAttribute('href')).toBe('/ops/approvals?id=12');
  });
});
