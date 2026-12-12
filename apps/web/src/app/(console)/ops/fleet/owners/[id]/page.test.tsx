import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, ENGAGEMENTS, OWNERS, SHIFTS, SHORTFALLS, VEHICLES, routeFetch } from '../../testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ id: '2' }),
  useSearchParams: () => new URLSearchParams('day=2026-12-10'),
  usePathname: () => '/ops/fleet',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => ACCESS, getCachedAccess: () => ACCESS }));

beforeEach(() => { document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('fleet owner profile', () => {
  it('shows the owner, their cars, engagements and shortfalls', async () => {
    routeFetch({ '/fleet/admin/owners/': OWNERS, '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/engagements/': ENGAGEMENTS, '/fleet/admin/shortfalls/': SHORTFALLS });
    render(<Page />);
    expect(await screen.findByRole('heading', { name: 'Rao Cabs' })).toBeTruthy();
    expect(await screen.findByText('TS10XY7788')).toBeTruthy();
    expect(screen.getByText('Cars (1)')).toBeTruthy();
    expect(screen.getByText('Engagements (1)')).toBeTruthy();
  });
});
