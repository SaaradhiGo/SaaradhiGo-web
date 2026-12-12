import { vi } from 'vitest';

/** Shared by the fleet page tests: an operator who may read and manage fleets, and mocked answers. */
export const ACCESS = {
  id: 1, email: 'ops@example.test', full_name: 'Ops', is_superuser: false, is_break_glass: false,
  permissions: ['fleet.read', 'fleet.manage', 'fleet.cash_confirm', 'approval.check', 'driver.read', 'trip.read'], roles: [], scopes: [], access_model: 'scoped',
};

export const OWNERS = [
  { id: 1, kind: 'saaradhigo', legal_name: 'SaaradhiGo Fleet Pvt Ltd', trading_name: '', country: 'IN', status: 'active', home_node: 'IN-TG-HYD', overdue_alert_minutes: 30, cash_window_hours: 24 },
  { id: 2, kind: 'partner', legal_name: 'Rao Cabs LLP', trading_name: 'Rao Cabs', country: 'IN', status: 'onboarding', home_node: null, overdue_alert_minutes: 45, cash_window_hours: 12 },
];
const exp = (o: Record<string, string | null>) => ({ insurance_expiry: null, permit_expiry: null, fitness_expiry: null, puc_expiry: null, registration_expiry: null, ...o });
export const VEHICLES = [
  { id: 10, plate: 'TS09EV0001', vehicle_type: 'sedan', make: 'Tata', model: 'Tigor EV', colour: 'White', fuel_type: 'electric', battery_kwh: '26.0', rated_range_km: 315, approval_status: 'pending', status: 'active', fleet_owner_id: 1, expiries: exp({ insurance_expiry: '2020-01-05', permit_expiry: '2027-11-30' }) },
  { id: 11, plate: 'TS10XY7788', vehicle_type: 'suv', make: 'Toyota', model: 'Innova', colour: 'Grey', fuel_type: 'diesel', battery_kwh: null, rated_range_km: null, approval_status: 'approved', status: 'active', fleet_owner_id: 2, expiries: exp({ puc_expiry: '2099-03-01' }) },
];
export const ENGAGEMENTS = [
  { id: 5, driver_id: 18, fleet_owner_id: 2, type: 'contractor', version: 1, terms: { rent: 1 }, currency: 'INR', status: 'active', starts_on: '2026-11-30', ends_on: null },
];
const handover = (kind: string, odo: number, battery: number, extra = {}) => ({ id: odo, kind, odometer_km: odo, fuel_percent: null, battery_percent: battery, range_km: 200, damage: null, cash_expected_minor: null, cash_handed_minor: null, currency: 'INR', photos: [], ...extra });
export const CASH_PENDING = { expected_minor: 150000, declared_minor: 100000, received_minor: null, state: 'not_received', pending_shortfall_minor: 0, received_by: null, received_at: null, currency: 'INR' };
export const SHIFTS = [
  {
    id: 9, driver_id: 18, vehicle_id: 10, plate: 'TS09EV0001', engagement_id: 5, status: 'closed', planned_start: '2026-12-10T03:30:00Z', planned_end: '2026-12-10T12:30:00Z',
    checked_out_at: '2026-12-10T03:40:00Z', checked_in_at: '2026-12-10T12:20:00Z', close_reason: '',
    driver: { id: 18, name: 'Ravi Kumar', ref: 'D-18' }, vehicle: { plate: 'TS09EV0001', make: 'Tata', model: 'Tigor EV', fuel_type: 'electric' }, fleet_owner: { id: 1, name: 'SaaradhiGo Fleet Pvt Ltd' },
    handovers: [
      handover('check_out', 12000, 90, { photos: [{ id: 71, kind: 'front', damage_ref: null }] }),
      handover('check_in', 12180, 15, { damage: 'Scratch on left door', cash_expected_minor: 150000, cash_handed_minor: 100000, photos: [{ id: 72, kind: 'damage', damage_ref: 'd1' }], cash: { ...CASH_PENDING } }),
    ],
  },
];
export const TRIPS = [{ ref: 'T-881230', status: 'completed', payment_method: 'cash', fare_minor: 45000, completed_at: '2026-12-10T08:00:00Z' }];
export const DRIVERS = [
  { id: 18, ref: 'D-18', name: 'Ravi Kumar', photo_url: null, fleet_owner_id: 1, engagement_id: 5, engagement_type: 'contractor', engagement_status: 'active', documents: { status: 'approved', licence_expiry: '2027-11-30' } },
];
export const SHORTFALLS = [
  { id: 3, shift_id: 9, driver_id: 18, fleet_owner_id: 1, amount_minor: 50000, currency: 'INR', status: 'pending', approval_request_id: null },
  { id: 4, shift_id: 8, driver_id: 18, fleet_owner_id: 1, amount_minor: 20000, currency: 'INR', status: 'confirmed', approval_request_id: 12 },
  { id: 5, shift_id: 7, driver_id: 18, fleet_owner_id: 1, amount_minor: 10000, currency: 'INR', status: 'cleared', approval_request_id: null },
];

/** Answers GETs from `data` (matched on the path inside ?to=), records POSTs, replies `post` to them. */
export function routeFetch(data: Record<string, unknown>, post: unknown = {}, postError?: { code: string; message: string }) {
  const fn = vi.fn(async (url: string, init?: RequestInit) => {
    const path = decodeURIComponent(String(url).split('?to=').pop() ?? '').split('?')[0];
    if (init?.method === 'POST' && postError) {
      return { ok: false, status: 409, json: async () => ({ status: 'error', error: { code: postError.code, message: postError.message } }) };
    }
    const body = init?.method === 'POST' ? post : data[path];
    return body === undefined
      ? { ok: false, status: 404, json: async () => ({ status: 'error', error: { message: 'Not found.' } }) }
      : { ok: true, status: 200, json: async () => ({ status: 'success', data: body }) };
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}
