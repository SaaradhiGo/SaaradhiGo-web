/**
 * Service areas (round 18): the API shapes of `/pricing/admin/service-areas/`, the calls, and the
 * words the screens use. The server works out names, codes and market settings; nothing is typed.
 */
import { api } from '@/lib/api';
import { plural } from '@/lib/plural';
import { outerRing, type Geometry, type PolygonGeoJson, type Position, type Zone } from '@/lib/zones';

const BASE = '/pricing/admin/service-areas';

export type CountryCode = 'IN' | 'US';
export const COUNTRIES: { code: CountryCode; name: string; detail: string }[] = [
  { code: 'IN', name: 'India', detail: 'INR · km · GST' },
  { code: 'US', name: 'USA', detail: 'USD · miles · sales tax' },
];

export type SpecialKind = 'airport' | 'railway_station' | 'bus_stand';
export const SPECIAL_KINDS: { key: SpecialKind; label: string }[] = [
  { key: 'airport', label: 'Airport' },
  { key: 'railway_station', label: 'Railway station' },
  { key: 'bus_stand', label: 'Bus stand' },
];

export type Centre = { lat: number; lng: number };
export type StateRow = { code: string; name: string; areas: number };
export type CityHit = {
  ref: string; name: string; kind: string; detail: string; centre: Centre;
  covered_by: { id: number; code: string; name: string } | null; distance_km?: number;
};
export type PlaceHit = { ref: string; name: string; kind: string; detail: string; centre: Centre; has_boundary: boolean };

export type DraftBody =
  | { kind: 'city'; country: CountryCode; state: string; refs: string[]; geometry?: Geometry }
  | {
    kind: 'special'; zone: number; special_kind: SpecialKind; place_ref: string;
    shape: 'boundary' | 'circle'; radius_m?: number; geometry?: Geometry; extend_parent?: boolean;
  };

export type DraftResult = {
  values: {
    code: string; name: string; country: string; state_code: string; city: string; zone_type: string;
    parent: string | number | null; priority: number; currency: string; timezone_name: string;
    distance_unit: string; tax_mode: string; geo_node: string | null;
  };
  geometry: Geometry;
  official_geometry: Geometry;
  area_km2: number;
  vertex_count: number;
  credit: string;
  new_city_node: boolean;
  problems: { code: string; message: string }[];
  special: null | {
    inside: boolean;
    parent: { id: number; code: string; name: string };
    extend: null | { zone_id: number; zone_code: string; zone_name: string; geometry: Geometry; added_km2: number };
  };
};

export type AreaPreview = {
  kind: 'city' | 'special';
  trips_scanned: number;
  trips_moved: number;
  riders_affected: number;
  transitions: { from: string | null; to: string | null; trips: number }[];
  cards: { id?: number; zone?: string; vehicle_type_name?: string }[];
  drivers_whose_city_would_change: number | null;
  /** Who can approve this request (round 18): the console's approval label reads it. */
  approval?: { self_approval: boolean; other_checkers: number };
};

export type Overrides = Partial<Record<'name' | 'code' | 'currency' | 'timezone_name' | 'distance_unit' | 'tax_mode', string>>;

const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();

export const areaApi = {
  states: (country: CountryCode) => api.get<{ states: StateRow[] }>(`${BASE}/states/?${qs({ country })}`),
  cities: (country: CountryCode, state: string, q: string) =>
    api.get<{ credit: string; cities: CityHit[] }>(`${BASE}/cities/?${qs({ country, state, q })}`),
  nearby: (ref: string, exclude: string[]) =>
    api.get<{ credit: string; cities: CityHit[] }>(`${BASE}/nearby/?${qs({ ref, exclude: exclude.join(',') })}`),
  places: (zone: number, kind: SpecialKind, q: string) =>
    api.get<{ credit: string; places: PlaceHit[] }>(`${BASE}/places/?${qs({ zone: String(zone), kind, ...(q ? { q } : {}) })}`),
  draft: (body: DraftBody) => api.post<DraftResult>(`${BASE}/draft/`, body),
  preview: (body: DraftBody & { extend_parent?: boolean }) => api.post<AreaPreview>(`${BASE}/preview/`, body),
  create: (body: DraftBody & { extend_parent?: boolean; reason: string; overrides?: Overrides; override_reason?: string }) =>
    api.post<never>(`${BASE}/create/`, body),
};

export const polygonOf = (ring: Position[]): PolygonGeoJson => ({ type: 'Polygon', coordinates: [[...ring, ring[0]]] });

/** The ring a person can drag: one outline with no holes, else null (shown, not edited). */
export const draggableRing = (g: Geometry | null | undefined): Position[] | null =>
  (g && g.type === 'Polygon' && g.coordinates.length === 1 ? outerRing(g) : null);

export const distanceWord = (u: string) => (u === 'mi' ? 'Miles' : 'Kilometres');

export function taxWord(mode: string, country: string, stateName: string): string {
  const added = mode === 'additive';
  const name = country === 'US' ? `Sales tax (${stateName})` : 'GST';
  return `${name}, ${added ? 'added on top' : 'included in the fare'}`;
}

export const radiusWord = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

/** What changes, in one line per figure. The drivers figure is left out where it does not apply (null). */
export function impactFigures(p: AreaPreview): { value: number; label: string }[] {
  const drivers = p.drivers_whose_city_would_change;
  return [
    ...(p.kind === 'city' && typeof drivers === 'number' ? [{ value: drivers, label: 'drivers whose city would change' }] : []),
    { value: p.riders_affected, label: 'riders affected' },
    { value: p.cards.length, label: p.cards.length === 0 ? 'fare cards (none set for this area yet)' : 'fare cards' },
    { value: p.trips_moved, label: `of ${plural(p.trips_scanned, 'recent trip')} would have started here` },
  ];
}

export function specialKindWord(z: Zone): string {
  const k = z.metadata?.special_kind;
  return SPECIAL_KINDS.find((s) => s.key === k)?.label ?? 'Special area';
}

export const isSpecial = (z: Zone) => z.zone_type === 'subzone' && z.parent !== null;

/** What an area covers: the cities the server recorded on it, else its city. */
export function coversOf(z: Zone): string {
  const list = z.metadata?.cities;
  if (Array.isArray(list)) {
    const names = list
      .map((c) => (typeof c === 'string' ? c : (c as { name?: unknown })?.name))
      .filter((n): n is string => typeof n === 'string' && n !== '');
    if (names.length) return names.join(', ');
  }
  return z.city;
}

/** Areas in their given order, each special area moved to sit under the city it is inside. */
export function groupAreas(zones: Zone[]): Zone[] {
  const ids = new Set(zones.map((z) => z.id));
  const under = new Map<number, Zone[]>();
  for (const z of zones) {
    if (isSpecial(z) && ids.has(z.parent as number)) under.set(z.parent as number, [...(under.get(z.parent as number) ?? []), z]);
  }
  const out: Zone[] = [];
  const add = (z: Zone) => { out.push(z); for (const c of under.get(z.id) ?? []) add(c); };
  for (const z of zones) if (!(isSpecial(z) && ids.has(z.parent as number))) add(z);
  return out;
}
