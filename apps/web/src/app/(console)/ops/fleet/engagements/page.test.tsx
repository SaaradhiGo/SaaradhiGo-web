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

describe('fleet engagements', () => {
  it('lists engagements and ends one with a reason', async () => {
    const fetchMock = routeFetch({ '/fleet/admin/engagements/': ENGAGEMENTS, '/fleet/admin/owners/': OWNERS }, ENGAGEMENTS[0]);
    render(<Page />);
    expect(await screen.findByText('30 Nov 2026')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    fireEvent.change(await screen.findByLabelText('Reason'), { target: { value: 'Left the company' } });
    fireEvent.click(screen.getByRole('button', { name: 'End engagement' }));
    await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => String(u).includes('/engagements/5/end/') && i?.method === 'POST')).toBe(true));
  });
});
