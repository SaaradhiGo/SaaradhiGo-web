import { useCallback, useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { withScope } from '@/lib/adminScope';
import { expiryCheck, localToday } from '@/lib/kycReview';
import { timeZoneFor } from '@/lib/consoleTime';
import type { ChipTone } from '@/components/console/kit/StatusChip';

/** Shapes of servers/fleet/views.py (`_owner_out`, `_vehicle_out`, `_engagement_out`, `_shift_out`). */
export type FleetOwner = {
  id: number; kind: 'saaradhigo' | 'partner'; legal_name: string; trading_name: string; country: string;
  status: string; home_node: string | null; overdue_alert_minutes: number; cash_window_hours: number;
};

export const DOC_KEYS = ['insurance_expiry', 'permit_expiry', 'fitness_expiry', 'puc_expiry', 'registration_expiry'] as const;
export type DocKey = (typeof DOC_KEYS)[number];
export const DOC_LABEL: Record<DocKey, string> = {
  insurance_expiry: 'Insurance', permit_expiry: 'Permit', fitness_expiry: 'Fitness',
  puc_expiry: 'Pollution (PUC)', registration_expiry: 'Registration',
};

export type FleetVehicle = {
  id: number; plate: string; vehicle_type: string; make: string; model: string; colour: string;
  fuel_type: string; battery_kwh: string | null; rated_range_km: number | null;
  approval_status: string; status: string; fleet_owner_id: number;
  expiries: Record<DocKey, string | null>;
};

export type FleetEngagement = {
  id: number; driver_id: number; fleet_owner_id: number; type: string; version: number;
  terms: Record<string, unknown>; currency: string; status: string; starts_on: string; ends_on: string | null;
};

export type CashState = 'none' | 'not_received' | 'received' | 'short';
export type HandoverCash = {
  expected_minor: number | null; declared_minor: number | null; received_minor: number | null; state: CashState;
  pending_shortfall_minor: number | null; received_by: string | null; received_at: string | null; currency: string;
};
export type HandoverPhoto = { id: number; kind: string; damage_ref: string | null };
export type Handover = {
  id: number; kind: 'check_out' | 'check_in' | string; odometer_km: number | null; fuel_percent: number | null;
  battery_percent: number | null; range_km: number | null; damage: unknown;
  cash_expected_minor: number | null; cash_handed_minor: number | null; currency: string; photos: HandoverPhoto[]; cash?: HandoverCash;
};
export type FleetShift = {
  id: number; driver_id: number; vehicle_id: number; plate: string; engagement_id: number; status: string;
  planned_start: string; planned_end: string; checked_out_at: string | null; checked_in_at: string | null;
  close_reason: string; handovers: Handover[];
  driver?: { id: number; name: string; ref: string };
  vehicle?: { plate: string; make: string; model: string; colour: string; fuel_type: string; vehicle_type: string | null };
  fleet_owner?: { id: number; name: string } | null;
  cash_collected_minor?: number;
};
export type ShiftTrip = { ref: string; status: string; payment_method: string; fare_minor: number | null; completed_at: string | null };
export type FleetShiftDetail = FleetShift & { trips: ShiftTrip[] };
export type FleetDriver = {
  id: number; ref: string; name: string; photo_url: string | null; fleet_owner_id: number; engagement_id: number | null;
  engagement_type: string | null; engagement_status: string | null; documents: { status: string; licence_expiry: string | null };
};

export const FUEL_WORD: Record<string, string> = { petrol: 'Petrol', diesel: 'Diesel', cng: 'CNG', electric: 'Electric' };
export const fuelWord = (f: string | null | undefined) => (f ? (FUEL_WORD[f.toLowerCase()] ?? f.charAt(0).toUpperCase() + f.slice(1)) : '—');
export const PHOTO_WORD: Record<string, string> = {
  front: 'Front', back: 'Back', left: 'Left', right: 'Right', interior: 'Interior', odometer: 'Odometer', damage: 'Damage',
};
export const photoWord = (k: string) => PHOTO_WORD[k.toLowerCase()] ?? (k.charAt(0).toUpperCase() + k.slice(1));

export type FleetShortfall = {
  id: number; shift_id: number; driver_id: number; fleet_owner_id: number; amount_minor: number;
  currency: string; status: string; approval_request_id: number | null;
};

export const ownerName = (o: Pick<FleetOwner, 'legal_name' | 'trading_name'> | undefined) =>
  o ? (o.trading_name || o.legal_name) : '—';

/** A fetch with a reload; the error text is the server's own when it sent one. */
export function useFleetList<T>(path: string) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setRows(await api.get<T[]>(withScope(path)));
    } catch (e) {
      setRows(null);
      setError(e instanceof ApiError ? e.message : 'This could not be loaded.');
    }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { rows, error, reload: load };
}

export const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

export const APPROVAL_TONE: Record<string, ChipTone> = {
  approved: 'good', pending: 'info', rejected: 'critical', suspended: 'caution',
};

/** Red when expired or within 7 days; amber within 30; the board sorts on `days`. */
export type DocState = { tone: ChipTone; days: number; word: string };
export function docState(iso: string | null | undefined, today = localToday()): DocState | null {
  const c = expiryCheck(iso, today);
  if (c.state === 'none') return null;
  const n = (d: number) => `${d} day${d === 1 ? '' : 's'}`;
  if (c.state === 'expired') return { tone: 'critical', days: -c.days, word: `Expired ${n(c.days)} ago` };
  if (c.days <= 7) return { tone: 'critical', days: c.days, word: c.days === 0 ? 'Expires today' : `Expires in ${n(c.days)}` };
  if (c.days <= 30) return { tone: 'caution', days: c.days, word: `Expires in ${n(c.days)}` };
  return { tone: 'good', days: c.days, word: `Valid, ${n(c.days)} left` };
}

/** The calendar day (YYYY-MM-DD) an instant falls on in the owner's market. */
export function shiftDay(iso: string, country: string | undefined): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneFor(country) ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** The car coming back: the driver's check-in, or the one ops recorded when they closed the shift. */
/** A driver's name and reference as the shifts list gave them; a driver not on it reads as a word. */
/** The cash column on the shifts list. */
export function cashWord(c: HandoverCash | undefined, fmt: (minor: number, cur: string) => string): string {
  if (!c || c.state === 'none') return '—';
  if (c.state === 'not_received') return 'Not yet received';
  if (c.state === 'short') return `Short ${fmt(c.pending_shortfall_minor ?? Math.max((c.expected_minor ?? 0) - (c.received_minor ?? 0), 0), c.currency)}`;
  return 'Received';
}

export const driverMap = (shifts: FleetShift[] | null) =>
  new Map((shifts ?? []).flatMap((s) => (s.driver ? [[s.driver_id, s.driver] as const] : [])));
export const driverLabel = (id: number, drivers: ReturnType<typeof driverMap>) => {
  const d = drivers.get(id);
  return d ? (d.name || d.ref) : 'Driver';
};

export const handoverOf = (s: FleetShift, side: 'out' | 'in') =>
  (side === 'out' ? s.handovers.find((h) => h.kind === 'check_out')
    : s.handovers.find((h) => h.kind === 'check_in') ?? s.handovers.find((h) => h.kind === 'ops_close')) ?? null;

export const SHIFT_WORD: Record<string, string> = {
  planned: 'Planned', active: 'On the road', closed: 'Closed', closed_by_ops: 'Closed by ops', cancelled: 'Cancelled',
};
export const shiftTone = (status: string): ChipTone =>
  status === 'active' ? 'info' : status === 'cancelled' ? 'caution' : status === 'planned' ? 'neutral' : 'good';

export const damageText = (d: unknown): string => {
  if (!d) return 'None noted';
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.length ? d.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('; ') : 'None noted';
  const o = d as Record<string, unknown>;
  return Object.keys(o).length ? JSON.stringify(o) : 'None noted';
};

/** Opens the tab first (a click, so it is not blocked), then points it at the short-lived link; never logged. */
export async function openPhoto(id: number): Promise<void> {
  const tab = window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  try {
    const r = await api.get<{ url: string }>(`/fleet/photos/${id}/url/`);
    if (tab) tab.location.href = r.url;
  } catch (e) {
    tab?.close();
    throw e;
  }
}
