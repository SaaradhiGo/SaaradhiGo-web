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

describe('fleet shifts', () => {
  it('shows the chosen day only, and links to the handover record', async () => {
    routeFetch({ '/fleet/admin/shifts/': [...SHIFTS, { ...SHIFTS[0], id: 99, planned_start: '2026-12-11T03:30:00Z' }], '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS });
    render(<Page />);
    expect((await screen.findByRole('link', { name: 'Handover' })).getAttribute('href')).toBe('/ops/fleet/shifts/9');
    expect(screen.getAllByRole('link', { name: 'Handover' })).toHaveLength(1);
    expect(screen.getByText('Ravi Kumar', { exact: false })).toBeTruthy();
  });

  it('records cash handed over for a checked-in shift', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/shifts/': SHIFTS, '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS }, SHIFTS[0]);
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Record cash' }));
    fireEvent.change(screen.getByLabelText('Amount received'), { target: { value: '500' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Record cash' }).at(-1)!);
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes('/shifts/9/cash/') && String(i?.body).includes('"amount_minor":50000'))).toBe(true));
  });
});
