import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TOKEN_KEY } from '@/lib/api';
import Page from './page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ id: '77' }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
  usePathname: () => '/ops/trips/77',
}));
vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) {
    return <a href={href} {...rest}>{children}</a>;
  },
}));
vi.mock('@/lib/adminScope', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/adminScope')>();
  const access = {
    id: 1, email: 'ops@example.test', full_name: 'Ops', is_superuser: false, is_break_glass: false,
    permissions: ['trip.read', 'driver.read', 'support.read', 'support.reply', 'safety.read', 'fleet.read'], roles: [], scopes: [], access_model: 'scoped',
  };
  return { ...actual, useAdminAccess: () => access, getCachedAccess: () => access };
});

const DETAIL = {
  id: 77, ref: 'HYD-261116-K7Q4', status: 'completed', pickup: { address: 'A', lat: null, lng: null }, destination: { address: 'B', lat: null, lng: null },
  timeline: { requested_at: '2026-01-01T10:00:00Z' }, rider: null, driver: null, vehicle: null,
  fare: { estimated_fare: '100', final_fare: '100', estimated_distance_km: null, actual_distance_km: null, surge_multiplier: '1.00', payment_method: 'cash', payment_status: 'paid', breakdown: null },
  payments: [], ratings: [], receipts: [], chat: { total: 1, messages: [{ id: 1, sender_role: 'rider', body: 'Where are you', is_system: false, created_at: null }] },
  driver_cancellations: [], promo: null, zone: null,
  sos_events: [{ id: 5, status: 'open', created_at: '2026-01-01T10:05:00Z', acknowledged_at: null, resolved_at: null }],
  calls: [
    { id: 1, from_role: 'rider', started_at: '2026-01-01T10:02:00Z', ended_at: '2026-01-01T10:04:05Z', duration_seconds: 125 },
    { id: 2, from_role: 'driver', started_at: '2026-01-01T10:06:00Z', ended_at: null, duration_seconds: 0 },
  ],
  audit_trail: [{ id: 1, action: 'trip_note_added', created_at: '2026-01-01T11:00:00Z', reason: 'checked', created_by: { label: 'Asha', role: 'ops' } }],
};

describe('trip record page', () => {
  it('shows the ref, keeps the SOS above the tabs, and switches tabs', async () => {
    render(<Page />);
    expect(await screen.findByText('HYD-261116-K7Q4')).toBeTruthy();
    expect(screen.getByText('SOS on this trip')).toBeTruthy();
    expect(screen.queryByText('Where are you')).toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: 'Messages' }));
    await waitFor(() => expect(screen.getByText('Where are you')).toBeTruthy());
    fireEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(screen.getByText(/checked/)).toBeTruthy();
  });

  it('shows the fleet shift and owner when the trip ran in a fleet car', async () => {
    const fleet = { shift_id: 9, shift_status: 'active', planned_start: '2026-01-01T04:00:00Z', planned_end: '2026-01-01T12:00:00Z', fleet_owner_id: 4, fleet_owner_name: 'Rao Cabs', plate: 'TS09AB1234' };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, fleet } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    expect(screen.getByRole('link', { name: /Handover record/ }).getAttribute('href')).toBe('/ops/fleet/shifts/9');
    expect(screen.getByRole('link', { name: 'Rao Cabs' }).getAttribute('href')).toBe('/ops/fleet/owners/4');
  });

  it('names sales tax and the regulatory fee on a US trip, and keeps the GST line for India', async () => {
    const base = { currency: 'USD', estimated_minor: 2952, final_minor: 2952, charged_minor: 2952, cancellation_fee_minor: 0, tax_minor: 0, tax_stub: true, breakdown: null };
    const us = { ...base, sales_tax_minor: 300, regulatory_fee_minor: 150, pretax_minor: 2502 };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, fare_minor: us } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    expect(await screen.findByText('Sales tax')).toBeTruthy();
    expect(screen.getByText('Regulatory fee')).toBeTruthy();
    expect(screen.queryByText('(GST stub, per receipt)')).toBeNull();
    cleanup();
    const india = { ...base, currency: 'INR', sales_tax_minor: null, regulatory_fee_minor: null, pretax_minor: null };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, fare_minor: india } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    fireEvent.click(screen.getByRole('tab', { name: 'Money' }));
    expect(await screen.findByText('(GST stub, per receipt)')).toBeTruthy();
    expect(screen.queryByText('Sales tax')).toBeNull();
  });

  it('has no fleet panel for a driver-owned car', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, fleet: null } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    expect(screen.queryByText('Fleet car')).toBeNull();
  });

  it('writes vehicle document dates as day, month, year', async () => {
    const vehicle = { id: 1, type: 'sedan', brand: 'Toyota', model: 'Etios', color: 'White', vehicle_number: 'TS09AB1234', insurance_expiry: '2027-11-30', permit_expiry: null, fitness_expiry: null, puc_expiry: null };
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, vehicle } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    expect(screen.getByText('30 Nov 2027')).toBeTruthy();
  });

  it('lists the calls: who called whom and for how long', async () => {
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    fireEvent.click(screen.getByRole('tab', { name: 'Messages' }));
    expect(screen.getByText(/Rider called the driver · 2 min 5 s/)).toBeTruthy();
    expect(screen.getByText(/Driver called the rider · not answered/)).toBeTruthy();
  });

  it('says so when nobody called', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, calls: [] } }) })));
    render(<Page />);
    await screen.findByText('HYD-261116-K7Q4');
    fireEvent.click(screen.getByRole('tab', { name: 'Messages' }));
    expect(screen.getByText('No calls on this trip.')).toBeTruthy();
  });

  it('opens a support ticket from the trip and links to it', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/ticket/') && init?.method === 'POST') {
        return { ok: true, status: 201, json: async () => ({ status: 'success', data: { ticket_id: 501, ticket_ref: 'SUP-HYD-9QX2' } }) };
      }
      return { ok: true, status: 200, json: async () => ({ status: 'success', data: DETAIL }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<Page />);
    fireEvent.click(await screen.findByRole('button', { name: 'Open support ticket…' }));
    // No driver on this trip: the ticket can only be for the rider.
    expect(screen.queryByLabelText('Driver')).toBeNull();
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'lost_item' } });
    const open = screen.getByRole('button', { name: 'Open ticket' }) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/What it is about/), { target: { value: 'Left a bag in the car' } });
    fireEvent.click(open);
    const link = await screen.findByRole('link', { name: 'SUP-HYD-9QX2' });
    expect(link.getAttribute('href')).toBe('/ops/support/501');
    const post = fetchMock.mock.calls.find(([u, i]) => String(u).includes('/ticket/') && i?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ for: 'rider', issue_type: 'lost_item', priority: 'normal', description: 'Left a bag in the car' });
  });

  it('shows Rest until only while the lockout is in the future', async () => {
    const driver = (until: string) => ({ driver_id: 3, phone_number: null, full_name: 'Ravi', status: 'offline', approved: true, ratings: '4.9', total_trips: 9, license_expiry: null, fatigue_lockout_until: until });
    const serve = (until: string) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: { ...DETAIL, driver: driver(until) } }) })));
    serve('2020-01-01T00:00:00Z');
    const past = render(<Page />);
    await screen.findByText('Ravi');
    expect(screen.queryByText('Rest until')).toBeNull();
    past.unmount();
    serve('2999-01-01T00:00:00Z');
    render(<Page />);
    expect(await screen.findByText('Rest until')).toBeTruthy();
  });
});

beforeEach(() => {
  window.localStorage.clear();
  document.cookie = 'sg-staff-in=1; path=/';
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', data: DETAIL }) })));
});
afterEach(() => cleanup());
