import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, ENGAGEMENTS, OWNERS, SHIFTS, SHORTFALLS, VEHICLES, routeFetch } from '../../testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useParams: () => ({ id: '9' }),
  useSearchParams: () => new URLSearchParams('day=2026-12-10'),
  usePathname: () => '/ops/fleet',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => ACCESS, getCachedAccess: () => ACCESS }));

beforeEach(() => { document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('shift handover record', () => {
  it('puts check-out and check-in side by side with numbers, damage and photos', async () => {
    routeFetch({ '/fleet/admin/shifts/': SHIFTS, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect(await screen.findByRole('heading', { name: 'Check-out' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Check-in' })).toBeTruthy();
    expect(screen.getByText('Scratch on left door')).toBeTruthy();
    expect(screen.getByText('180 km driven')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'front' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /damage/ })).toBeTruthy();
    expect(screen.getByText('₹1,000')).toBeTruthy();
  });
});
