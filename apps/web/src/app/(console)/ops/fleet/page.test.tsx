import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';
import { ACCESS, OWNERS, routeFetch } from './testKit';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/ops/fleet',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) { return <a href={href} {...rest}>{children}</a>; },
}));
vi.mock('@/lib/adminScope', async (importActual) => ({ ...(await importActual<typeof import('@/lib/adminScope')>()), useAdminAccess: () => ACCESS, getCachedAccess: () => ACCESS }));

beforeEach(() => { document.cookie = 'sg-staff-in=1; path=/'; });
afterEach(() => cleanup());

describe('fleet owners', () => {
  it('lists owners, each linking to its profile', async () => {
    routeFetch({ '/fleet/admin/owners/': OWNERS });
    render(<Page />);
    expect((await screen.findByRole('link', { name: 'Rao Cabs' })).getAttribute('href')).toBe('/ops/fleet/owners/2');
    expect(screen.getByText('SaaradhiGo Fleet Pvt Ltd')).toBeTruthy();
  });

  it('adds an owner and reloads the list', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/owners/': OWNERS }, OWNERS[1]);
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add owner' }));
    fireEvent.change(screen.getByLabelText('Legal name'), { target: { value: 'New Fleet LLP' } });
    fireEvent.click(screen.getAllByRole('button', { name: 'Add owner' }).at(-1)!);
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => i?.method === 'POST' && String(i.body).includes('New Fleet LLP'))).toBe(true));
  });

  it('says so when the list cannot be loaded', async () => {
    routeFetch({});
    render(<Page />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
