'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { interpretWrite } from '@/lib/trips';
import {
  TYPE_WORDS, fieldWord, changeBody, changedFields, draftFromZone, draftProblem, isEditable,
  outerRings, polygonFromRows, previewBody, ringFromRows, rowsFromGeometry, rowsFromRing, rowsProblem,
  type Draft, type ImpactResult, type Position, type Zone,
} from '@/lib/zones';
import { ZoneMap, type MapZone, type PointMark } from '@/components/console/zones/ZoneMap';
import { ImpactPanel } from '@/components/console/zones/ImpactPanel';
import { PointTester } from '@/components/console/zones/PointTester';
import { ApprovalLabel } from '@/components/console/areas/parts';

/**
 * The draft editor for an existing area: its edge (dragged on the map), its settings, the impact
 * preview and "send for approval". New areas are made by the Add service area flow.
 *
 * NOTHING HERE CHANGES A ZONE. Submitting raises a `zone.change` request that is decided in
 * Approvals. The preview and the point tester only read.
 */

export function ZoneEditor({ zone, zones, onSent, onCancel }: {
  /** The zone being changed. */
  zone: Zone;
  /** Every in-scope zone, for the context map and the parent choice. */
  zones: Zone[];
  onSent: (message: string) => void;
  onCancel?: () => void;
}) {
  const editable = isEditable(zone.polygon_geojson);
  const [draft, setDraft] = useState<Draft>(() => draftFromZone(zone));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [impact, setImpact] = useState<ImpactResult | null>(null);
  const [impactState, setImpactState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [point, setPoint] = useState<PointMark>(null);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const seq = useRef(0);
  const ids = { name: useId(), type: useId(), priority: useId(), state: useId(), city: useId(), parent: useId(),
    cur: useId(), tz: useId(), unit: useId(), tax: useId(), fee: useId(), feeLabel: useId(), search: useId(), kycTarget: useId(), lowBelow: useId(), lowMin: useId(),
    why: useId(), override: useId() };

  const country = zone.country;
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));

  const problem = draftProblem(draft, reason, { creating: false });
  const changes = changedFields(zone, draft);
  const marketTouched = changes.some((f) => ['currency', 'timezone_name', 'distance_unit'].includes(f));
  const shapeProblem = rowsProblem(draft.rows);
  const ring = useMemo<Position[] | null>(() => (shapeProblem ? null : ringFromRows(draft.rows)), [draft.rows, shapeProblem]);

  // The preview: debounced, and only for a shape that can be one. A later answer never
  // overwrites a newer one.
  const fixed = useMemo(() => ({ code: '', geoNode: '', country }), [country]);
  const bodyKey = JSON.stringify(previewBody(zone, draft, fixed));
  useEffect(() => {
    if (!editable || shapeProblem) { setImpact(null); setImpactState('idle'); return; }
    const mine = ++seq.current;
    setImpactState('loading');
    const t = setTimeout(async () => {
      try {
        const result = await api.post<ImpactResult>('/pricing/admin/zones/preview/', JSON.parse(bodyKey));
        if (mine !== seq.current) return;
        setImpact(result); setImpactState('idle');
      } catch {
        if (mine !== seq.current) return;
        setImpact(null); setImpactState('error');
      }
    }, 600);
    return () => clearTimeout(t);
  }, [bodyKey, editable, shapeProblem]);

  const onRing = useCallback((r: Position[]) => set('rows', rowsFromRing(r)), []);

  const mapZones = useMemo<MapZone[]>(() => zones
    .filter((z) => z.id !== zone.id)
    .map((z) => ({ key: z.code, label: z.name, rings: outerRings(z.polygon_geojson), tone: z.is_active ? 'live' : 'inactive' })),
  [zones, zone]);
  const originalZone = useMemo<MapZone[]>(() => [
    { key: `${zone.code} now`, label: `${zone.name} as it is now`, rings: outerRings(zone.polygon_geojson), tone: 'compare' },
  ], [zone]);

  const fit = useMemo(() => outerRings(zone.polygon_geojson), [zone]);
  const allZones = useMemo(() => [...mapZones, ...originalZone], [mapZones, originalZone]);

  const reset = () => set('rows', rowsFromGeometry(zone.polygon_geojson));

  function pick(la: number, ln: number) {
    setPoint({ lat: la, lng: ln });
    setLat(String(la));
    setLng(String(ln));
  }
  function typed(nextLat: string, nextLng: string) {
    setLat(nextLat); setLng(nextLng);
    const a = Number(nextLat); const b = Number(nextLng);
    setPoint(nextLat.trim() !== '' && nextLng.trim() !== '' && Number.isFinite(a) && Number.isFinite(b) ? { lat: a, lng: b } : null);
  }

  async function send() {
    if (problem) { setError(problem); return; }
    setBusy(true); setError(null);
    try {
      const body = await api.patch<never>(`/pricing/admin/zones/${zone.id}/`, changeBody(zone, draft, reason));
      const result = interpretWrite(body, 'The change was applied.');
      onSent(result.message);
    } catch (err) {
      setError(err instanceof ApiError && err.fromServer ? err.message : 'That did not go through. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }

  const draftForTester = useCallback(() => {
    if (!editable || shapeProblem || polygonFromRows(draft.rows) === null) return null;
    return previewBody(zone, draft, fixed);
  }, [editable, shapeProblem, draft, zone, fixed]);

  const parents = zones.filter((z) => z.is_active && z.id !== zone.id && z.country === country);

  return (
    <div className="zn-editor">
      <div className="zn-editor__cols">
        <section className="ops-form" aria-label="Zone settings">
          <div>
            <label className="ops-form__label" htmlFor={ids.name}>Name</label>
            <input id={ids.name} className="input" value={draft.name} onChange={(e) => set('name', e.target.value)} />
          </div>
          <div className="zn-grid2">
            <div>
              <label className="ops-form__label" htmlFor={ids.type}>Type</label>
              <select id={ids.type} className="input" value={draft.zone_type} onChange={(e) => set('zone_type', e.target.value)}>
                {Object.entries(TYPE_WORDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div>
              <label className="ops-form__label" htmlFor={ids.priority}>Priority</label>
              <input id={ids.priority} className="input" inputMode="numeric" value={draft.priority}
                onChange={(e) => set('priority', e.target.value)} />
            </div>
            <div>
              <label className="ops-form__label" htmlFor={ids.state}>State code</label>
              <input id={ids.state} className="input" value={draft.state_code} onChange={(e) => set('state_code', e.target.value)} />
            </div>
            <div>
              <label className="ops-form__label" htmlFor={ids.city}>City name</label>
              <input id={ids.city} className="input" value={draft.city} onChange={(e) => set('city', e.target.value)} />
            </div>
          </div>
          <div>
            <label className="ops-form__label" htmlFor={ids.parent}>Inside zone (optional)</label>
            <select id={ids.parent} className="input" value={draft.parent} onChange={(e) => set('parent', e.target.value)}>
              <option value="">None (a top-level zone)</option>
              {parents.map((z) => <option key={z.code} value={z.code}>{z.name} ({z.code})</option>)}
            </select>
            <p className="help m-0">An airport or campus must lie inside its parent. The server checks it.</p>
          </div>

          <details className="zn-market" open={marketTouched}>
            <summary>Market settings</summary>
            <p className="help m-0">
              Leave these blank to use the country&apos;s defaults. Changing currency, time zone or distance unit away from the
              country&apos;s default needs a reason.
            </p>
            <div className="zn-grid2">
              <div>
                <label className="ops-form__label" htmlFor={ids.cur}>Currency</label>
                <input id={ids.cur} className="input" value={draft.currency} onChange={(e) => set('currency', e.target.value.toUpperCase())} />
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.unit}>Distance unit</label>
                <select id={ids.unit} className="input" value={draft.distance_unit} onChange={(e) => set('distance_unit', e.target.value)}>
                  <option value="">Country default</option>
                  <option value="km">Kilometres</option>
                  <option value="mi">Miles</option>
                </select>
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.tz}>Time zone</label>
                <input id={ids.tz} className="input" value={draft.timezone_name} onChange={(e) => set('timezone_name', e.target.value)} />
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.tax}>Tax</label>
                <select id={ids.tax} className="input" value={draft.tax_mode} onChange={(e) => set('tax_mode', e.target.value)}>
                  <option value="">Country default</option>
                  <option value="inclusive">Included in the fare</option>
                  <option value="additive">Added on top</option>
                </select>
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.fee}>Per-trip fee</label>
                <input id={ids.fee} className="input" inputMode="decimal" value={draft.per_trip_fee} onChange={(e) => set('per_trip_fee', e.target.value)} />
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.feeLabel}>Fee name</label>
                <input id={ids.feeLabel} className="input" value={draft.per_trip_fee_label} onChange={(e) => set('per_trip_fee_label', e.target.value)} />
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.search}>Driver search time (seconds)</label>
                <input id={ids.search} className="input" inputMode="numeric" placeholder="180" value={draft.dispatch_timeout_seconds}
                  onChange={(e) => set('dispatch_timeout_seconds', e.target.value)} aria-describedby={`${ids.search}-help`} />
                <p id={`${ids.search}-help`} className="caption text-ink-muted">How long to look for a driver before the rider is told nobody is nearby. 30 to 900; blank uses the parent zone or 180.</p>
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.kycTarget}>KYC review target (working days)</label>
                <input id={ids.kycTarget} className="input" inputMode="numeric" placeholder="1" value={draft.kyc_review_target_days}
                  onChange={(e) => set('kyc_review_target_days', e.target.value)} aria-describedby={`${ids.kycTarget}-help`} />
                <p id={`${ids.kycTarget}-help`} className="caption text-ink-muted">Past this, the KYC queue marks a driver past target and alerts; drivers are told the same number. 1 to 10; blank uses the parent zone or 1.</p>
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.lowBelow}>Low rating: average below</label>
                <input id={ids.lowBelow} className="input" inputMode="decimal" placeholder="4.5" value={draft.low_rating_below}
                  onChange={(e) => set('low_rating_below', e.target.value)} aria-describedby={`${ids.lowBelow}-help`} />
                <p id={`${ids.lowBelow}-help`} className="caption text-ink-muted">A driver here is &ldquo;Low rating&rdquo; below this average. 1 to 5; blank uses the parent zone or 4.5.</p>
              </div>
              <div>
                <label className="ops-form__label" htmlFor={ids.lowMin}>Low rating: from at least (ratings)</label>
                <input id={ids.lowMin} className="input" inputMode="numeric" placeholder="10" value={draft.low_rating_min_ratings}
                  onChange={(e) => set('low_rating_min_ratings', e.target.value)} aria-describedby={`${ids.lowMin}-help`} />
                <p id={`${ids.lowMin}-help`} className="caption text-ink-muted">Fewer ratings than this is never &ldquo;Low rating&rdquo;. 1 to 1000; blank uses the parent zone or 10.</p>
              </div>
            </div>
            {marketTouched ? (
              <div>
                <label className="ops-form__label" htmlFor={ids.override}>Reason for the market override</label>
                <input id={ids.override} className="input" value={draft.marketOverrideReason}
                  onChange={(e) => set('marketOverrideReason', e.target.value)} />
              </div>
            ) : null}
          </details>
        </section>

        <section className="zn-editor__shape" aria-label="Shape">
          {editable ? (
            <>
              <ZoneMap
                caption="Draft shape on the map of zones"
                zones={allZones}
                draftRing={ring} onDraftRing={onRing} fit={fit}
                point={point} onPoint={pick}
              />
              {shapeProblem && draft.rows.length > 0 ? <p className="help m-0" role="status">{shapeProblem}</p> : null}
              {zone && changes.includes('polygon_geojson') ? (
                <div className="zn-editor__actions">
                  <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={reset}>Reset to the current shape</button>
                </div>
              ) : null}
            </>
          ) : (
            <div className="ops-note" role="status">
              <b>This zone has several parts or holes.</b> The console shows it but cannot edit its shape. Its settings can still be
              changed.
            </div>
          )}
        </section>
      </div>

      {editable ? <ImpactPanel result={impact} state={impactState} currency={zone.currency || draft.currency || 'INR'} special={zone.zone_type === 'subzone'} /> : null}

      {editable ? (
        <section aria-label="Try a point against this draft">
          <h3 className="ops-subhead">Try a point against this draft</h3>
          <PointTester lat={lat} lng={lng} onLat={(v) => typed(v, lng)} onLng={(v) => typed(lat, v)} draftBody={draftForTester} />
        </section>
      ) : null}

      <section className="ops-form" aria-label="Send for approval">
        <div>
          <label className="ops-form__label" htmlFor={ids.why}>Why (kept in the audit log and shown to the checker)</label>
          <textarea id={ids.why} className="input" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </div>
        {changes.length > 0 ? (
          <div className="ops-confirm">
            <b>This request will change</b>
            <span>{changes.map(fieldWord).join(' · ')}</span>
          </div>
        ) : null}
        {problem && (reason || draft.rows.length > 0) ? <p className="help m-0" role="note">{problem}</p> : null}
        {error ? <div className="alert-error" role="alert">{error}</div> : null}
        <div className="zn-editor__actions">
          <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={() => void send()}
            disabled={busy || problem !== null || changes.length === 0}>
            {busy ? 'Sending…' : 'Send for approval'}
          </button>
          {onCancel ? <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={onCancel}>Cancel</button> : null}
        </div>
        <ApprovalLabel />
        <p className="help m-0">Nothing changes until it is approved. Trips already booked keep the zone they were booked in.</p>
      </section>
    </div>
  );
}
