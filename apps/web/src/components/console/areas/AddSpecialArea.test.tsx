import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Zone } from '@/lib/zones';
import { AddSpecialArea } from './AddSpecialArea';

vi.mock('next/link', () => ({
  default: function LinkStub({ href, children, ...rest }: React.ComponentProps<'a'> & { href: string }) {
    return <a href={href} {...rest}>{children}</a>;
  },
}));
vi.mock('@/components/console/PageLink', () => ({
  PageLink: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/console/zones/ZoneMap', () => ({
  ZoneMap: ({ zones }: { zones: { tone: string }[] }) => <div data-testid="map">{zones.map((z) => z.tone).join(',')}</div>,
}));

const SQUARE = { type: 'Polygon' as const, coordinates: [[[78.4, 17.2], [78.5, 17.2], [78.5, 17.3], [78.4, 17.2]] as [number, number][]] };
const PARENT = { id: 3, code: 'IN-TG-HYD', name: 'Hyderabad', polygon_geojson: SQUARE } as unknown as Zone;
let inside = false;
const posts: { url: string; body: Record<string, unknown> }[] = [];

beforeEach(() => {
  inside = false; posts.length = 0;
  document.cookie = 'sg-staff-in=1; path=/';
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const body = init?.body ? JSON.parse(String(init.body)) : null;
    if (body) posts.push({ url: u, body });
    const data = u.includes('places') ? { credit: 'OSM', places: [{ ref: 'osm:W1', name: 'Rajiv Gandhi Airport', kind: 'airport', detail: 'aerodrome', centre: { lat: 17.24, lng: 78.43 }, has_boundary: true }] }
      : u.includes('draft') ? {
        values: { code: 'IN-TG-HYD-AIR', name: 'Hyderabad airport' }, geometry: SQUARE, official_geometry: SQUARE, area_km2: 22, vertex_count: 4, credit: 'OSM', new_city_node: false,
        // As the server: outside and not extending is a problem; extending drops it.
        problems: inside || body?.extend_parent ? [] : [{ code: 'OUTSIDE_PARENT', message: 'Rajiv Gandhi Airport is outside Hyderabad.' }],
        special: { inside, parent: { id: 3, code: 'IN-TG-HYD', name: 'Hyderabad' }, extend: inside ? null : { zone_id: 3, zone_code: 'IN-TG-HYD', zone_name: 'Hyderabad', geometry: SQUARE, added_km2: 40 } },
      }
        : u.includes('preview') ? { kind: 'special', trips_scanned: 90, trips_moved: 31, riders_affected: 0, transitions: [], cards: [], drivers_whose_city_would_change: null }
          : u.includes('create') ? { state: 'pending_approval', approval_request: { id: 5, status: 'requested' } }
            : { on: true };
    return { ok: true, status: 200, json: async () => ({ success: true, data }) };
  }));
});
afterEach(() => cleanup());

const save = () => screen.getByRole('button', { name: /Save and preview impact/ }) as HTMLButtonElement;
const choose = async () => {
  render(<AddSpecialArea parent={PARENT} />);
  fireEvent.click(await screen.findByRole('button', { name: /Rajiv Gandhi Airport/ }));
  await screen.findByText('IN-TG-HYD-AIR');
};

describe('add special area', () => {
  it('outside the city: cannot save until the city is extended, and never shows drivers', async () => {
    await choose();
    expect(screen.getByText('Rajiv Gandhi Airport is outside Hyderabad')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Extend Hyderabad to include it' }));
    expect(screen.getByTestId('map').textContent).toBe('area,proposed,special');
    await waitFor(() => expect(posts.some((p) => p.url.includes('draft') && p.body.extend_parent === true)).toBe(true));
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect(await screen.findByText('riders affected')).toBeTruthy();
    expect(screen.queryByText(/drivers/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Reason for the checker (required)'), { target: { value: 'Airport fee' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for approval' }));
    await screen.findByText(/request #5/);
    expect(posts.find((p) => p.url.includes('create'))!.body).toMatchObject({ kind: 'special', zone: 3, place_ref: 'osm:W1', shape: 'boundary', extend_parent: true });
  });

  it('a circle sends its radius', async () => {
    inside = true;
    await choose();
    fireEvent.click(screen.getByRole('button', { name: 'Circle' }));
    fireEvent.change(screen.getByLabelText('Radius'), { target: { value: '500' } });
    await waitFor(() => expect(posts.some((p) => p.url.includes('draft') && p.body.radius_m === 500)).toBe(true));
    await waitFor(() => expect(save().disabled).toBe(false));
  });
});
