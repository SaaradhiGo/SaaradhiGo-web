// Booking a ride from the browser, against the backend that already does it.
//
// NOTHING ABOUT A FARE, A ZONE, A DRIVER OR A TRIP STATE IS DECIDED HERE.
// The server prices the trip, picks the zone, runs dispatch and owns the
// lifecycle. This module is a transport: it sends what the existing rider
// app sends and renders what comes back. Re-deriving any of it in TypeScript
// would be a second set of business rules to drift against the first.
//
// THE CONTRACTS, as they exist today:
//
//   GET  /pricing/vehicle-types/?lat=&lng=   categories priced at a point
//   POST /ride/estimate-fare/                the quote, with currency + units
//   POST /ride/maps/geocode                  destination search (needs a key)
//   WS   /ws/ride/request/?token=            {"action":"request", ...}
//        -> connection_established | current_trip | trip_created
//           | dispatch_failed | error
//   WS   /ws/ride/trip/<id>/?token=          trip_update | trip_status_update
//                                            | command_ack | trip_taken
//   POST /ride/trip/<id>/cancel/             {"reason": one of five}
//
// `vehicle_type` is sent as the catalogue string the server gave us, never a
// value this file invents.

import { ApiError, publicApi } from './api';
import { readRiderToken } from './publicAuth';
import type { FareLines } from './area/rider';

export type LatLng = { lat: number; lng: number };

export type Zone = {
  code: string;
  name: string;
  country: string;
  currency: string;
  distance_unit: 'km' | 'mi';
  timezone?: string;
  /** 14 Nov: what a visitor may pay with at this pickup (Idaho: card only); absent on old servers. */
  payment_methods?: string[];
};

/** `min_fare` is optional: the public endpoint may not carry a price yet. */
export type VehicleCategory = {
  type: string;
  description: string;
  min_fare?: number | string | null;
};

export type Serviceability = {
  serviceable: boolean;
  zone: Zone | null;
  vehicle_types: VehicleCategory[];
};

export type FareQuote = {
  estimated_fare: string;
  currency?: string | null;
  distance_unit?: string | null;
  fare_breakdown?: Record<string, unknown>;
  /** 12 Nov: "How this fare is worked out", the same lines as the tax invoice. */
  fare_lines?: FareLines | null;
  /** The quote to book at: the fare holds until it expires (servers/ride/quotes.py). */
  quote_id?: string | null;
  quote_expires_at?: string | null;
  /** Minutes until the nearest driver of this class, or null when unknown. */
  pickup_eta_min?: number | null;
  drivers_nearby?: boolean;
  /** A cancellation fee from an earlier trip that this booking carries (MVAG 2025), shown before booking. */
  cancellation_due?: { amount: string; currency: string; trip_ids: number[] } | null;
  /** 27 Nov (trip charges): the waiting terms locked with this fare, or null where there are none. */
  waiting_terms?: { free_minutes: number; per_minute_minor: number; words: string; sample?: boolean } | null;
  /** 13 Nov: the city has not launched yet. Fares show; Book says this message instead. */
  launching?: { code: string; message: string } | null;
};

/** "Tell me when we launch" (13 Nov): idempotent per rider and city. */
export async function tellMeAtLaunch(at: { lat: number; lng: number }) {
  const { publicApi } = await import('./api');
  return publicApi.post<{ city: string; already_live: boolean }>('/platform/launch-interest/', at);
}

/** Seats per class, as the rider app shows them. */
const SEATS: Record<string, number> = {
  auto: 3, mini: 4, hatchback: 4, sedan: 4, suv: 6, bike: 1,
};

/** "5 min · 4 seats" or "No drivers nearby · 4 seats"; null when nothing is known. */
export function rideMeta(type: string, quote: FareQuote | null | undefined): string | null {
  const seats = SEATS[type.trim().toLowerCase()];
  const seatText = seats ? `${seats} ${seats === 1 ? 'seat' : 'seats'}` : null;
  let when: string | null = null;
  if (quote) {
    const eta = quote.pickup_eta_min;
    if (typeof eta === 'number' && Number.isFinite(eta)) {
      when = `${Math.max(1, Math.round(eta))} min`;
    } else if (quote.drivers_nearby === false) {
      when = 'No drivers nearby';
    }
  }
  const parts = [when, seatText].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Which categories can actually be priced at this pickup point. */
export async function serviceabilityAt(point: LatLng): Promise<Serviceability> {
  return publicApi.get<Serviceability>(
    `/pricing/vehicle-types/?lat=${point.lat}&lng=${point.lng}`,
  );
}

/**
 * The quote. The server recomputes distance and duration itself -- ours are
 * a hint, and it will not price a trip on numbers the client supplied.
 */
export async function quoteFare(params: {
  pickup: LatLng;
  destination: LatLng;
  distanceKm: number;
  durationMin: number;
  vehicleType: string;
}): Promise<FareQuote> {
  return publicApi.post<FareQuote>(
    '/ride/estimate-fare/',
    {
      pickup_lat: params.pickup.lat,
      pickup_long: params.pickup.lng,
      destination_lat: params.destination.lat,
      destination_long: params.destination.lng,
      distance_km: params.distanceKm,
      duration_min: params.durationMin,
      vehicle_type: params.vehicleType,
    },
    readRiderToken(),
  );
}

export type SearchField = 'pickup' | 'drop';

// One Google billing session per search: one token across the keystrokes and the
// details call, then a fresh one. Pickup and drop search independently.
const sessions: Partial<Record<SearchField, string>> = {};

export function sessionToken(field: SearchField): string {
  const existing = sessions[field];
  if (existing) return existing;
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  const token = c?.randomUUID
    ? c.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  sessions[field] = token;
  return token;
}

export function endSearchSession(field: SearchField): void {
  delete sessions[field];
}

export type Place = {
  description: string;
  place_id: string;
  /** Google's split of the suggestion: the place name, then where it is (14 Nov: two lines). */
  structured_formatting?: { main_text?: string; secondary_text?: string };
};

/**
 * Destination search.
 *
 * The field the server reads is `input`. It answers 502 API_ERROR when
 * GOOGLE_MAPS_API_KEY is unset, which is a real, recoverable condition on a
 * deployment that has not had the key provisioned -- not a bug to hide. The
 * caller surfaces it rather than falling back to invented places.
 */
export async function searchPlaces(
  query: string,
  near?: LatLng | null,
  field: SearchField = 'pickup',
  /** A service-zone code: suggestions are then restricted to that zone. */
  zone?: string | null,
  /** 14 Nov: the country chosen in the header; ranks the results when there is no location. */
  market?: string | null,
): Promise<Place[]> {
  // BIAS THE SEARCH, OR GET THE WRONG HEMISPHERE. Unbiased, the autocomplete
  // is worldwide: "Banjara" typed by a rider in Hyderabad returned
  // "Banjaran, Bandung Regency, West Java, Indonesia" as its first result,
  // with Banjara Hills nowhere in the list. The server already accepts a
  // `location` bias and passes it to the provider; it simply was not being
  // sent.
  const data = await publicApi.post<{ predictions?: Place[]; results?: Place[] }>(
    '/ride/maps/geocode',
    {
      input: query,
      session_token: sessionToken(field),
      ...(near ? { location: `${near.lat},${near.lng}` } : {}),
      ...(zone ? { zone } : {}),
      ...(market ? { market } : {}),
    },
    readRiderToken(),
  );
  return data?.predictions ?? data?.results ?? [];
}

export async function placeToPoint(
  placeId: string,
  field: SearchField = 'pickup',
): Promise<LatLng | null> {
  const token = sessionToken(field);
  endSearchSession(field);
  const data = await publicApi.post<{
    location?: { lat?: number; lng?: number };
    result?: { geometry?: { location?: { lat: number; lng: number } } };
  }>('/ride/maps/place-details', { place_id: placeId, session_token: token }, readRiderToken());

  const loc = data?.location ?? data?.result?.geometry?.location;
  if (!loc || typeof loc.lat !== 'number' || typeof loc.lng !== 'number') {
    return null;
  }
  return { lat: loc.lat, lng: loc.lng };
}

/** A drawable route: the encoded polyline plus what the server measured. */
export type RouteLine = {
  /** Google's encoded polyline, decoded by the map component. */
  points: string;
  distanceText: string;
  durationText: string;
  distanceMeters: number;
  durationSeconds: number;
};

/**
 * The road route between two points, for DRAWING only.
 *
 * Nothing here feeds the fare. `estimate-fare` recomputes distance
 * server-side from the same provider and that remains the only number a
 * rider is charged on -- this is the same journey rendered, not a second
 * opinion about what it costs.
 *
 * The server proxies Routes API, caches the answer for 5 minutes on the
 * coordinate pair, and rate-limits per rider, so calling this repeatedly for
 * the same leg is cheap. Callers should still avoid asking on every GPS
 * frame; see the route key in the booking page.
 */
export async function routeBetween(
  origin: LatLng,
  destination: LatLng,
): Promise<RouteLine | null> {
  const data = await publicApi.post<{
    status?: string;
    routes?: Array<{
      legs?: Array<{
        distance?: { text?: string; value?: number };
        duration?: { text?: string; value?: number };
      }>;
      overview_polyline?: { points?: string };
    }>;
  }>(
    '/ride/maps/directions',
    {
      origin_lat: origin.lat,
      origin_lng: origin.lng,
      dest_lat: destination.lat,
      dest_lng: destination.lng,
    },
    readRiderToken(),
  );

  const route = data?.routes?.[0];
  const points = route?.overview_polyline?.points;
  if (!points) return null;

  const leg = route?.legs?.[0];
  return {
    points,
    distanceText: leg?.distance?.text ?? '',
    durationText: leg?.duration?.text ?? '',
    distanceMeters: leg?.distance?.value ?? 0,
    durationSeconds: leg?.duration?.value ?? 0,
  };
}

export function isMapsUnavailable(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'API_ERROR';
}

/** Straight-line distance, used ONLY as the hint the server may ignore. */
export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const la1 = (a.lat * Math.PI) / 180;
  const la2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)) * 100) / 100;
}

// WebSocket

function wsBase(): string {
  const explicit = process.env.NEXT_PUBLIC_WS_BASE_URL;
  if (explicit) return explicit.replace(/\/$/, '');

  // Derive from the API base so one variable is enough in most deployments:
  // https://host/api/v1 -> wss://host
  const api = process.env.NEXT_PUBLIC_API_BASE_URL ?? '';
  try {
    const u = new URL(api);
    return `${u.protocol === 'https:' ? 'wss:' : 'ws:'}//${u.host}`;
  } catch {
    return '';
  }
}

export type SocketEvent = { type: string; [key: string]: unknown };

/**
 * A websocket that reports its own state honestly.
 *
 * `onEvent` receives every frame. `onState` reports connecting / open /
 * closed so the UI can say "reconnecting" instead of appearing to work while
 * nothing is arriving -- a booking screen that looks live but is not is how
 * a rider waits for a driver who was never requested.
 */
export class RideSocket {
  private ws: WebSocket | null = null;
  private closedByUs = false;

  constructor(
    private path: string,
    private onEvent: (e: SocketEvent) => void,
    private onState: (s: 'connecting' | 'open' | 'closed') => void,
  ) {}

  open() {
    const session = readRiderToken();
    const base = wsBase();
    if (!session || !base) {
      this.onState('closed');
      return;
    }
    this.closedByUs = false;
    this.onState('connecting');
    // 14 Nov: the page holds no token, so the socket opens with a single-use, 30-second ticket
    // issued to the session (POST /auth/ws-ticket/), never a token in the URL.
    void publicApi.post<{ ticket?: string }>('/auth/ws-ticket/', {}, session)
      .then((r) => {
        if (this.closedByUs) return;
        if (!r?.ticket) { this.onState('closed'); return; }
        this.connect(`${base}${this.path}${this.path.includes('?') ? '&' : '?'}ticket=${encodeURIComponent(r.ticket)}`);
      })
      .catch(() => this.onState('closed'));
  }

  private connect(url: string) {
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => this.onState('open');
    ws.onmessage = (ev) => {
      try {
        this.onEvent(JSON.parse(ev.data as string) as SocketEvent);
      } catch {
        /* a frame we cannot parse is not a frame we can act on */
      }
    };
    ws.onclose = () => {
      this.onState('closed');
      this.ws = null;
    };
    ws.onerror = () => this.onState('closed');
  }

  send(payload: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }

  close() {
    this.closedByUs = true;
    this.ws?.close();
    this.ws = null;
  }

  get wasClosedByUs() {
    return this.closedByUs;
  }
}

/**
 * Why a rider cancels (11 Nov): nothing preselected, and the reasons follow the trip state.
 * Before a driver is assigned there is no driver to be late or at the wrong point.
 */
export const CANCEL_BEFORE_DRIVER = [
  { value: 'changed_plans', label: 'Changed my plans' },
  { value: 'booked_by_mistake', label: 'Booked by mistake' },
  { value: 'too_long', label: 'The wait is too long' },
  { value: 'other', label: 'Something else' },
] as const;
export const CANCEL_WITH_DRIVER = [
  ...CANCEL_BEFORE_DRIVER,
  { value: 'no_show', label: 'The driver did not arrive' },
  { value: 'wrong_location', label: 'The pickup point is wrong' },
  { value: 'safety', label: 'I feel unsafe' },
] as const;
/** @deprecated kept for older imports; the full set with a driver assigned. */
export const RIDER_CANCEL_REASONS = CANCEL_WITH_DRIVER;

/** What cancelling now costs (9 Nov): free (and until when), or the fee due on the next ride. */
export type CancelPreview = { free: boolean; free_until: string | null; fee: string | null; currency: string };
export async function cancelPreview(tripId: number | string) {
  return publicApi.get<CancelPreview>(`/ride/trip/${tripId}/cancel-preview/`, readRiderToken());
}

export async function cancelTrip(tripId: number | string, reason: string) {
  return publicApi.post(`/ride/trip/${tripId}/cancel/`, { reason }, readRiderToken());
}

export async function tripDetail(tripId: number | string) {
  return publicApi.get<Record<string, unknown>>(
    `/ride/trip/${tripId}/`,
    readRiderToken(),
  );
}

export async function rideHistory() {
  // `/ride/ride-history/`, not `/ride/history/`. The shorter path 404s --
  // caught by calling it against deployed QA with a real rider token, which
  // is the only way a wrong URL ever shows up: it type-checks perfectly.
  const data = await publicApi.get<{ results?: unknown[] }>(
    '/ride/ride-history/',
    readRiderToken(),
  );
  return data?.results ?? (Array.isArray(data) ? data : []);
}

/**
 * The driver card's facts from the accept broadcast's `driver_info` and
 * `vehicle_info`. Name and plate only: the phone number it also carries is
 * deliberately dropped.
 */
export function driverFromInfo(info: unknown, vehicle: unknown): Record<string, unknown> | null {
  const i = (info ?? {}) as Record<string, unknown>;
  const v = (vehicle ?? {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof i.name === 'string' && i.name.trim()) out.name = i.name.trim();
  const plate = v.vehicle_number;
  if (typeof plate === 'string' && plate.trim() && plate !== 'Unknown') {
    out.vehicle_number = plate.trim();
  }
  return Object.keys(out).length ? out : null;
}

/** "TS09QT0059" -> "TS 09 QT 0059", as the plate is printed; unknown shapes pass through. */
export function formatPlate(raw: string): string {
  const compact = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = /^([A-Z]{2})(\d{1,2})([A-Z]{1,3})(\d{1,4})$/.exec(compact);
  return m ? `${m[1]} ${m[2]} ${m[3]} ${m[4]}` : raw.trim();
}
