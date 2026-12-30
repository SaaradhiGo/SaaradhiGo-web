import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Page from './page';

vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) {
    return <a href={href} {...rest}>{children}</a>;
  },
}));
vi.mock('@/components/console/PageLink', () => ({
  PageLink: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/console/zones/ZoneMap', () => ({ ZoneMap: () => <div data-testid="map" /> }));
vi.mock('@/lib/adminScope', async (importActual) => {
  const actual = await importActual<typeof import('@/lib/adminScope')>();
  const access = { permissions: ['zone.read', 'zone.write'], scopes: [], roles: [] };
  return { ...actual, useAdminAccess: () => access, can: () => true };
});

const SQUARE = { type: 'Polygon', coordinates: [[[-114.5, 42.5], [-114.4, 42.5], [-114.4, 42.6], [-114.5, 42.5]]] };
const city = (ref: string, name: string, extra = {}) => ({ ref, name, kind: 'city', detail: 'City · Idaho', centre: { lat: 42, lng: -114 }, covered_by: null, ...extra });
let selfOn = true;
let outlook: { self_approval: boolean; other_checkers: number } | undefined = { self_approval: true, other_checkers: 0 };
let problems: { code: string; message: string }[] = [];
const posts: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  selfOn = true; outlook = { self_approval: true, other_checkers: 0 }; problems = []; posts.length = 0;
  document.cookie = 'sg-staff-in=1; path=/';
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = decodeURIComponent(String(url));
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body) posts.push({ url: u, body });
    const data = u.includes('/states/') ? { states: [{ code: 'ID', name: 'Idaho', areas: 1 }] }
      : u.includes('/cities/') ? { credit: 'c', cities: [city('tiger:1', 'Twin Falls'), city('tiger:9', 'Boise', { covered_by: { id: 2, code: 'US-ID-TV', name: 'Treasure Valley' } })] }
        : u.includes('/nearby/') ? { credit: 'c', cities: [city('tiger:2', 'Kimberly', { distance_km: 6.1 })] }
          : u.includes('/draft/') ? {
            values: { code: 'US-ID-TWF', name: 'Twin Falls area', country: 'US', state_code: 'ID', city: 'Twin Falls', zone_type: 'city', parent: null, priority: 10, currency: 'USD', timezone_name: 'America/Boise', distance_unit: 'mi', tax_mode: 'additive', geo_node: null },
            geometry: SQUARE, official_geometry: SQUARE, area_km2: 142, vertex_count: 10, credit: 'US Census TIGER/Line', new_city_node: false, problems, special: null,
          }
            : u.includes('/preview/') ? { kind: 'city', trips_scanned: 40, trips_moved: 3, riders_affected: 2, transitions: [], cards: [], drivers_whose_city_would_change: 14, approval: outlook }
              : u.includes('/create/') ? { state: 'pending_approval', approval_request: { id: 77, status: 'requested' }, duplicate: false }
                : u.includes('self-approval') ? { on: selfOn }
                  : [];
    return { ok: true, status: 200, json: async () => ({ success: true, data }) };
  }));
});
afterEach(() => cleanup());

async function toBoundary() {
  render(<Page />);
  fireEvent.click(screen.getByRole('button', { name: /USD · miles/ }));
  fireEvent.click(await screen.findByRole('button', { name: /Idaho/ }));
  fireEvent.change(screen.getByLabelText('Search for a city'), { target: { value: 'Twin' } });
  const covered = await screen.findByRole('button', { name: /Boise/ });
  expect((covered as HTMLButtonElement).disabled).toBe(true);
  expect(covered.textContent).toContain('inside Treasure Valley');
  fireEvent.click(screen.getByRole('button', { name: /Twin Falls/ }));
  fireEvent.click(screen.getByRole('button', { name: /Next: boundary/ }));
  await screen.findByText('US-ID-TWF');
}
const save = () => screen.getByRole('button', { name: /Save and preview impact/ }) as HTMLButtonElement;

describe('add service area', () => {
  it('picks a place, adds a nearby city, previews and sends for approval', async () => {
    await toBoundary();
    expect(screen.getByText('Sales tax (Idaho), added on top')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '+ Add nearby cities' }));
    fireEvent.click(await screen.findByRole('button', { name: /Kimberly/ }));
    await waitFor(() => expect(posts.some((p) => p.url.includes('/draft/') && String(p.body.refs) === 'tiger:1,tiger:2')).toBe(true));
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('drivers whose city would change')).toBeTruthy();
    expect(await screen.findByText('You can approve this yourself (self-approval is on until launch)')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reason for the checker (required)'), { target: { value: 'Launching Twin Falls' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    expect(await screen.findByText('Sent for approval · request #77')).toBeTruthy();
    const create = posts.find((p) => p.url.includes('/create/'))!;
    expect(create.body).toEqual({ kind: 'city', country: 'US', state: 'ID', refs: ['tiger:1', 'tiger:2'], reason: 'Launching Twin Falls' });
  });

  it('names the other checkers when the server says someone else approves it', async () => {
    outlook = { self_approval: false, other_checkers: 1 };
    await toBoundary();
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('Another admin approves this (1 can); self-approval applies only when nobody else can')).toBeTruthy();
    expect(screen.queryByText('You can approve this yourself (self-approval is on until launch)')).toBeNull();
  });

  it('says a second admin is needed when self-approval is off', async () => {
    outlook = undefined;
    selfOn = false;
    await toBoundary();
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('Needs a second admin to approve')).toBeTruthy();
  });

  it('keeps Save disabled while the server reports a problem', async () => {
    problems = [{ code: 'CITY_ZONES_OVERLAP', message: 'Overlaps Treasure Valley.' }];
    await toBoundary();
    expect(screen.getByText('Overlaps Treasure Valley.')).toBeTruthy();
    expect(save().disabled).toBe(true);
  });

  it('asks why before an override, and sends it', async () => {
    await toBoundary();
    const advanced = screen.getByText(/Advanced \(rare\)/).closest('details')!;
    fireEvent.change(within(advanced).getByLabelText('Name'), { target: { value: 'Magic Valley' } });
    expect(save().disabled).toBe(true);
    fireEvent.change(within(advanced).getByLabelText('Reason for the override'), { target: { value: 'Local name' } });
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    fireEvent.change(await screen.findByLabelText('Reason for the checker (required)'), { target: { value: 'Launching' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await screen.findByText(/request #77/);
    expect(posts.find((p) => p.url.includes('/create/'))!.body).toMatchObject({ overrides: { name: 'Magic Valley' }, override_reason: 'Local name' });
  });
});
