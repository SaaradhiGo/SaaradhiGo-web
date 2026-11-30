/**
 * The Stale trip panel's logic, kept out of the component so it can be tested.
 *
 * The server decides what may be done (`stale_actions` on the trip detail); this
 * only turns that answer into what the panel draws. A button is drawn when the
 * server said the call would be accepted, never otherwise, so the console does
 * not offer an action that will fail.
 */

import { formatMinor } from '@/lib/trips';

/** Which of the owner's two rules a release reason triggers. */
export type EndRule = 'standard' | 'platform_funded';

export type ReasonCodeOption = { code: string; label: string; rule: EndRule };

export type StaleActions = {
  can_resolve: boolean;
  is_stale: boolean;
  mark_reviewed: boolean;
  release_driver: boolean;
  /** A: finished trip, driver still marked busy. B: ghost trip before pickup. C: started trip. */
  release_case: 'A' | 'B' | 'C' | null;
  /** The reason codes a started trip's release needs (case C); empty otherwise. */
  reason_codes: ReasonCodeOption[];
  reason_min_length: number;
  reason_max_length: number;
};

export type StaleDetail = {
  silent_seconds: number | null;
  last_activity_at: string | null;
  flagged_at: string | null;
  reviewed_at: string | null;
  reviewed_by: { id: number; label: string; role: string } | null;
};

export type StaleStep = 'mark_reviewed' | 'release_driver';

export type PanelModel = {
  /** Draw the panel at all. */
  show: boolean;
  /** The steps to offer as buttons, in order. */
  buttons: StaleStep[];
  /** The operator can see the panel but holds no action (read-only role). */
  readOnly: boolean;
};

export const REASON_MIN = 5;
export const REASON_MAX = 500;

/** What the panel shows for a trip, from the server's `stale` and `stale_actions` answers. */
export function panelModel(
  stale: { is_stale: boolean; reason: string | null } | null | undefined,
  actions: StaleActions | null | undefined,
): PanelModel {
  const hidden: PanelModel = { show: false, buttons: [], readOnly: false };
  if (!actions) return hidden;
  const isStale = Boolean(stale?.is_stale);
  // A finished trip whose driver is still marked busy is not "stale" but is offered the repair.
  const repair = actions.release_driver && actions.release_case === 'A';
  if (!isStale && !repair) return hidden;
  const buttons: StaleStep[] = [];
  if (actions.mark_reviewed) buttons.push('mark_reviewed');
  if (actions.release_driver) buttons.push('release_driver');
  return {
    show: true,
    buttons,
    readOnly: buttons.length === 0,
  };
}

/** "12 minutes", "1 hour 5 minutes": how long the driver has been silent. */
export function silentFor(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return 'unknown';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 1) return 'less than a minute';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = `${hours} hour${hours === 1 ? '' : 's'}`;
  if (hours >= 24) return `${Math.floor(hours / 24)} day${Math.floor(hours / 24) === 1 ? '' : 's'} ${hours % 24} hour${hours % 24 === 1 ? '' : 's'}`;
  return rest ? `${h} ${rest} minute${rest === 1 ? '' : 's'}` : h;
}

const REASON_WORDS: Record<string, string> = {
  driver_silent: 'The driver has gone quiet',
  driver_silent_long: 'The driver has been quiet for a long time',
  no_acceptance: 'No driver accepted this request',
  no_arrival: 'The driver accepted but has not arrived',
  no_activity_evidence: 'There is no sign of activity on this trip',
};
export function staleReasonText(reason: string | null | undefined): string {
  if (!reason) return 'This trip has stopped progressing';
  return REASON_WORDS[reason] ?? reason.replace(/_/g, ' ');
}

/** null when the reason is acceptable, otherwise what to tell the operator. */
export function reasonProblem(text: string, min = REASON_MIN, max = REASON_MAX): string | null {
  const t = text.trim();
  if (t.length === 0) return 'A reason is required.';
  if (t.length < min) return `Write at least ${min} characters.`;
  if (t.length > max) return `Keep it to ${max} characters or fewer (now ${t.length}).`;
  return null;
}

/** A plain statement of what pressing the button will do, read back before it. */
export function consequence(
  step: StaleStep, releaseCase: StaleActions['release_case'], rule?: EndRule | null,
): string {
  if (step === 'mark_reviewed') {
    return 'The stale flag is cleared and this is recorded as reviewed by you. The trip is not changed. If the driver comes back and goes quiet again, it is flagged again.';
  }
  if (releaseCase === 'A') {
    return 'This trip is already finished, but the driver is still marked busy. The mark is cleared so the driver can take trips again. The trip is not changed.';
  }
  if (releaseCase === 'C') {
    if (rule === 'platform_funded') {
      return 'The trip ends and the rider is not charged. SaaradhiGo pays the driver their earnings for the distance driven, and Finance is alerted. The driver can take trips again.';
    }
    if (rule === 'standard') {
      return 'The trip ends. The rider pays the fare for the distance actually driven, never more than the upfront price. The driver earns on that fare with the driver fee as usual, and can take trips again.';
    }
    return 'Choose why the trip is being ended. The reason decides what the rider pays and who pays the driver.';
  }
  return 'The trip will be cancelled with no charge to the rider and no fee to the driver, and the driver can take trips again.';
}

/** The release preview the server computes (`GET .../stale/release-preview/`). */
export type ReleasePreview = {
  reason_code: string;
  rule: EndRule;
  currency: string;
  payment_method: string;
  distance_km: string;
  distance_source: 'trail' | 'recorded' | 'none';
  elapsed_minutes: string;
  uncapped_fare_minor: number;
  upfront_price_minor: number;
  capped_fare_minor: number;
  cap_applied: boolean;
  rider_pays_minor: number;
  /** A promo held on the trip (module 12): what it takes off the capped fare, and what the rider
   * then pays. Absent from an older backend; 0 when there is no promo or the rider pays nothing. */
  promo_discount_minor?: number;
  rider_pays_after_promo_minor?: number;
  commission_percent: string | null;
  commission_minor: number | null;
  driver_earnings_minor: number | null;
  funded_by: 'rider' | 'platform';
  driver_collects_cash: boolean;
  /** A US (additive-tax) trip: the charged fare split into the fare before tax, the tax and the
   * per-trip fee. Null in an inclusive-tax market (India), and absent from an older backend. */
  pretax_fare_minor?: number | null;
  tax_minor?: number | null;
  per_trip_fee_minor?: number | null;
  /** The per-trip regulatory fee the platform owes when the rider is charged 0. */
  regulatory_fee_expense_minor?: number;
  tax_note?: string | null;
};

export type PreviewRow = { label: string; value: string; strong?: boolean };

/** The server's figures, laid out as the dialog shows them. No arithmetic here. */
export function previewRows(p: ReleasePreview): PreviewRow[] {
  const money = (minor: number | null) => formatMinor(minor, p.currency);
  const km = `${p.distance_km} km`;
  const source = p.distance_source === 'trail' ? 'from the recorded trail'
    : p.distance_source === 'recorded' ? 'from the recorded distance'
      : 'no trail recorded, counted as 0';
  const rows: PreviewRow[] = [
    { label: 'Distance driven', value: `${km} (${source})` },
    { label: 'Time charged', value: `${p.elapsed_minutes} min, up to the driver's last activity` },
    { label: 'Upfront price', value: money(p.upfront_price_minor) },
    {
      label: 'Fare for the distance driven',
      value: p.cap_applied
        ? `${money(p.capped_fare_minor)} (capped from ${money(p.uncapped_fare_minor)})`
        : money(p.capped_fare_minor),
    },
  ];
  // Tax and the per-trip fee are on the amount actually charged, within the upfront price (US).
  // Nothing is worked out here: the server's split, read back. A US accountant confirms the rule
  // (go-live blocker #15), which the note says.
  if (p.tax_minor != null && p.per_trip_fee_minor != null && p.pretax_fare_minor != null) {
    if (p.rule === 'platform_funded') {
      rows.push({ label: 'Tax and fee', value: 'None charged to the rider' });
      if ((p.regulatory_fee_expense_minor ?? 0) > 0) {
        rows.push({
          label: 'Regulatory fee',
          value: `${money(p.regulatory_fee_expense_minor ?? 0)} booked as a SaaradhiGo expense`,
        });
      }
    } else {
      rows.push({ label: 'Fare before tax', value: money(p.pretax_fare_minor) });
      rows.push({ label: 'Tax on the amount charged', value: money(p.tax_minor) });
      if (p.per_trip_fee_minor > 0) rows.push({ label: 'Per-trip fee', value: money(p.per_trip_fee_minor) });
    }
    if (p.tax_note) rows.push({ label: 'Note', value: p.tax_note });
  }
  // A promo applied to a booked trip is honoured: the platform pays the discount, the driver's
  // earnings and commission stay on the full capped fare. Under the platform-funded rule there is
  // nothing to discount (the rider pays 0) and the reservation is released.
  const promo = p.promo_discount_minor ?? 0;
  if (promo > 0) {
    rows.push({ label: 'Promo discount', value: `${money(promo)} (paid by SaaradhiGo)` });
  }
  const pays = promo > 0 ? (p.rider_pays_after_promo_minor ?? 0) : p.rider_pays_minor;
  rows.push({ label: 'Rider pays', value: pays > 0 ? money(pays) : 'Not charged', strong: true });
  if (p.driver_earnings_minor == null) {
    rows.push({ label: 'Driver earns', value: 'Worked out when the trip settles', strong: true });
  } else {
    rows.push({
      label: 'Driver earns',
      value: `${money(p.driver_earnings_minor)} after ${p.commission_percent ?? '0'}% commission`,
      strong: true,
    });
  }
  rows.push({
    label: 'Paid by',
    value: p.funded_by === 'platform' ? 'SaaradhiGo (platform-funded)' : 'The rider',
  });
  if (p.driver_collects_cash) {
    rows.push({ label: 'Cash trip', value: 'Recorded as a normal cash trip: the driver owes the driver fee.' });
  }
  return rows;
}

/** Whether the release can be sent: a started trip also needs a reason code. */
export function releaseReady(
  releaseCase: StaleActions['release_case'], code: string | null, reasonText: string,
  min = REASON_MIN, max = REASON_MAX,
): boolean {
  if (reasonProblem(reasonText, min, max)) return false;
  return releaseCase !== 'C' || Boolean(code);
}

export type StaleResult = {
  trip_id: number;
  outcome: string;
  case?: string;
  rule?: EndRule;
  driver_released?: boolean;
};

/** The sentence shown after an action succeeded. */
export function outcomeText(step: StaleStep, result: StaleResult | null | undefined): string {
  if (step === 'mark_reviewed') return 'Marked reviewed. The trip is unchanged.';
  if (!result) return 'Done.';
  if (result.case === 'C') {
    return result.rule === 'platform_funded'
      ? 'Trip ended. The rider was not charged and SaaradhiGo pays the driver. Finance has been alerted and the driver can take trips again.'
      : 'Trip ended. The rider pays the fare for the distance driven and the driver earns on it. Both have been told and the driver can take trips again.';
  }
  if (result.case === 'B') {
    return 'Trip cancelled with no charge to the rider and no fee to the driver. The rider has been told and the driver can take trips again.';
  }
  if (result.outcome === 'repaired_cleared') {
    return 'The driver is no longer marked busy and can take trips again.';
  }
  if (result.outcome === 'repaired_set') {
    return 'The driver has another active trip, so they were not released. Their live state was corrected to match.';
  }
  return 'Done.';
}

/** The refusal or failure shown inline (never a toast that disappears). */
export function failureText(err: unknown): { code: string | null; message: string } {
  const e = err as { fromServer?: boolean; message?: string; code?: string } | null;
  if (e && e.fromServer && e.message) return { code: e.code ?? null, message: e.message };
  return { code: null, message: 'That did not go through. Nothing was changed.' };
}
