import { cleanup, render, screen } from '@testing-library/react';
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
const held = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => held.current, getCachedAccess: () => held.current }));

beforeEach(() => { held.current = ACCESS; document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('fleet shifts', () => {
  it('shows the chosen day only, and links to the handover record', async () => {
    routeFetch({ '/fleet/admin/shifts/': [...SHIFTS, { ...SHIFTS[0], id: 99, planned_start: '2026-12-11T03:30:00Z' }], '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS });
    render(<Page />);
    expect((await screen.findByRole('link', { name: 'Handover' })).getAttribute('href')).toBe('/ops/fleet/shifts/9');
    expect(screen.getAllByRole('link', { name: 'Handover' })).toHaveLength(1);
    expect(screen.getByText('Ravi Kumar', { exact: false })).toBeTruthy();
  });

  it('shows the cash column in words, and no write buttons without fleet.manage', async () => {
    routeFetch({ '/fleet/admin/shifts/': SHIFTS, '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS });
    render(<Page />);
    expect(await screen.findByText('Not yet received')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Record cash' })).toBeNull();
  });

  it('hides Plan a shift and Close from a read-only user', async () => {
    held.current = { ...ACCESS, permissions: ['fleet.read'] };
    routeFetch({ '/fleet/admin/shifts/': [{ ...SHIFTS[0], status: 'active' }], '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS });
    render(<Page />);
    await screen.findByRole('link', { name: 'Handover' });
    expect(screen.queryByRole('button', { name: 'Plan a shift' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });
});
