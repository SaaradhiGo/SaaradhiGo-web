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

describe('fleet document expiry board', () => {
  it('sorts the soonest first and marks expired documents', async () => {
    routeFetch({ '/fleet/admin/vehicles/': VEHICLES, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    await screen.findByText('5 Jan 2020');
    const rows = screen.getAllByRole('row').slice(1).map((r) => r.textContent ?? '');
    expect(rows[0]).toContain('5 Jan 2020');
    expect(rows[0]).toMatch(/Expired/);
    expect(rows[1]).toContain('30 Nov 2027');
    expect(rows[2]).toContain('1 Mar 2099');
  });
});
