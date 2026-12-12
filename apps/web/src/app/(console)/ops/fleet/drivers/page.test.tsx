import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, DRIVERS, OWNERS, routeFetch } from '../testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/ops/fleet/drivers',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
const held = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => held.current, getCachedAccess: () => held.current }));

beforeEach(() => { held.current = ACCESS; document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('fleet drivers', () => {
  it('lists the driver with owner, engagement, document status and licence expiry', async () => {
    routeFetch({ '/fleet/admin/drivers/': DRIVERS, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect((await screen.findByRole('link', { name: 'Ravi Kumar' })).getAttribute('href')).toBe('/ops/drivers/18');
    expect(screen.getByText('D-18')).toBeTruthy();
    expect(screen.getByText('Contractor')).toBeTruthy();
    expect(screen.getByText('30 Nov 2027')).toBeTruthy();
  });

  it('shows the name as plain text without driver.read', async () => {
    held.current = { ...ACCESS, permissions: ['fleet.read'] };
    routeFetch({ '/fleet/admin/drivers/': DRIVERS, '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect(await screen.findByText('Ravi Kumar')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Ravi Kumar' })).toBeNull();
  });
});
