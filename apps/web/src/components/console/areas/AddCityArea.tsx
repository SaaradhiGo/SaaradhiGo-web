'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';

import { Skeleton } from '@/components/console/ui';
import { ZoneMap, type MapZone } from '@/components/console/zones/ZoneMap';
import {
  COUNTRIES, areaApi, distanceWord, draggableRing, polygonOf, taxWord,
  type AreaPreview, type CityHit, type CountryCode, type DraftBody, type Overrides, type StateRow,
} from '@/lib/areaBuilder';
import { outerRings, type Geometry, type Position, type Zone } from '@/lib/zones';
import { SendPanel } from './SendPanel';
import { Segmented, WorkedOut, serverMessage } from './parts';
import { useDraft } from './useDraft';

const STEPS = ['Country', 'State', 'City', 'Boundary', 'Review'];
type Chosen = { ref: string; name: string };
const NO_OVERRIDES: Overrides = {};

/** Add a service area: country, state and city are picked; everything else is worked out. */
export function AddCityArea({ zones }: { zones: Zone[] }) {
  const [step, setStep] = useState(1);
  const [country, setCountry] = useState<CountryCode | null>(null);
  const [states, setStates] = useState<StateRow[] | null>(null);
  const [state, setState] = useState<StateRow | null>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CityHit[] | null>(null);
  const [picked, setPicked] = useState<Chosen[]>([]);
  const [nearby, setNearby] = useState<CityHit[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  /** Edits of the edge, newest last; empty means the official boundary. */
  const [rings, setRings] = useState<Position[][]>([]);
  const [overrides, setOverrides] = useState<Overrides>(NO_OVERRIDES);
  const [overrideReason, setOverrideReason] = useState('');
  const [preview, setPreview] = useState<AreaPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchId = useId();

  useEffect(() => {
    if (!country) return undefined;
    let live = true;
    setStates(null);
    areaApi.states(country)
      .then((r) => { if (live) setStates(r.states); })
      .catch((err) => { if (live) setError(serverMessage(err, 'We could not load the states.')); });
    return () => { live = false; };
  }, [country]);

  useEffect(() => {
    const needle = q.trim();
    setHits(null);
    if (!country || !state || needle.length < 2) return undefined;
    let live = true;
    const t = setTimeout(() => {
      areaApi.cities(country, state.code, needle)
        .then((r) => { if (live) { setHits(r.cities); setError(null); } })
        .catch((err) => { if (live) setError(serverMessage(err, 'We could not search the cities.')); });
    }, 300);
    return () => { live = false; clearTimeout(t); };
  }, [q, country, state]);

  const refs = picked.map((p) => p.ref).join(',');
  useEffect(() => {
    if (!adding || !refs) return undefined;
    let live = true;
    setNearby(null);
    const [first, ...rest] = refs.split(',');
    areaApi.nearby(first, rest)
      .then((r) => { if (live) setNearby(r.cities); })
      .catch((err) => { if (live) { setNearby([]); setError(serverMessage(err, 'We could not load nearby cities.')); } });
    return () => { live = false; };
  }, [adding, refs]);

  const edited = rings.length ? rings[rings.length - 1] : null;
  const body = useMemo<DraftBody | null>(() => (step >= 4 && country && state && refs ? {
    kind: 'city', country, state: state.code, refs: refs.split(','), ...(edited ? { geometry: polygonOf(edited) } : {}),
  } : null), [step >= 4, country, state, refs, edited]); // eslint-disable-line react-hooks/exhaustive-deps
  const { draft, error: draftError, fresh } = useDraft(body);

  // Review: the preview of exactly what will be sent.
  const bodyKey = body ? JSON.stringify(body) : '';
  const [previewError, setPreviewError] = useState<string | null>(null);
  useEffect(() => {
    if (step !== 5 || !bodyKey) return undefined;
    let live = true;
    setPreview(null); setPreviewError(null);
    areaApi.preview(JSON.parse(bodyKey) as DraftBody)
      .then((r) => { if (live) setPreview(r); })
      .catch((err) => { if (live) setPreviewError(serverMessage(err, 'Try again in a moment.')); });
    return () => { live = false; };
  }, [step, bodyKey]);

  /** A change of place forgets the edits and the overrides made for the old one. */
  const forget = () => { setRings([]); setEditing(false); setOverrides(NO_OVERRIDES); setOverrideReason(''); };
  const pickCountry = (c: CountryCode) => {
    if (c !== country) { setCountry(c); setState(null); setPicked([]); setQ(''); forget(); }
    setStep(2);
  };
  const pickState = (s: StateRow) => {
    if (s.code !== state?.code) { setState(s); setPicked([]); setQ(''); forget(); }
    setStep(3);
  };
  const addCity = (c: CityHit) => { setPicked((p) => [...p, { ref: c.ref, name: c.name }]); forget(); };
  const removeCity = (ref: string) => {
    const next = picked.filter((p) => p.ref !== ref);
    setPicked(next); forget();
    if (next.length === 0) setStep(3);
  };

  const onRing = useCallback((r: Position[]) => setRings((all) => [...all, r]), []);

  const sent: Overrides = Object.fromEntries(Object.entries(overrides).filter(([, v]) => v?.trim()));
  const overriding = Object.keys(sent).length > 0;
  const needsReason = overriding && overrideReason.trim().length < 5;
  const ready = Boolean(draft) && fresh && draft!.problems.length === 0 && !needsReason;

  const context = useMemo<MapZone[]>(() => zones
    .filter((z) => z.is_active && z.country === country)
    .map((z) => ({ key: z.code, label: z.name, rings: outerRings(z.polygon_geojson), tone: 'inactive' })), [zones, country]);
  const official: Geometry | null = draft?.official_geometry ?? null;
  const shown: Geometry | null = edited ? polygonOf(edited) : draft?.geometry ?? null;
  const canDrag = draggableRing(shown);
  const mapZones = useMemo<MapZone[]>(() => [
    ...context,
    ...(shown && !(editing && canDrag) ? [{ key: draft?.values.code ?? 'new', label: draft?.values.name ?? 'New area', rings: outerRings(shown), tone: 'selected' as const }] : []),
  ], [context, shown, editing, canDrag, draft]);
  const fit = useMemo(() => (official ? outerRings(official) : null), [official]);

  const stepNote = [
    country ? COUNTRIES.find((c) => c.code === country)!.name : 'India or USA',
    state?.name ?? 'List',
    picked[0]?.name ?? 'Search',
    'Map',
    'Impact and approval',
  ];
  const covered = (hits ?? []).filter((h) => h.covered_by);

  return (
    <div className="sa-flow">
      <ol className="sa-steps">
        {STEPS.map((name, i) => {
          const n = i + 1;
          return (
            <li key={name}>
              <button type="button" className="sa-step" aria-current={n === step ? 'step' : undefined}
                data-done={n < step || undefined} disabled={n > step} onClick={() => setStep(n)}>
                <b>{n} {name}</b><span>{stepNote[i]}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {error ? <div className="alert-error" role="alert">{error}</div> : null}

      {step <= 3 ? (
        <div className="sa-cols sa-cols--pick">
          <section className="ops-card" aria-label="Country and state">
            <h2 className="sa-label">Country</h2>
            <div className="sa-tiles">
              {COUNTRIES.map((c) => (
                <button key={c.code} type="button" className="sa-tile" aria-pressed={country === c.code} onClick={() => pickCountry(c.code)}>
                  <span aria-hidden="true">{c.code}</span><b>{c.name}</b><small>{c.detail}</small>
                </button>
              ))}
            </div>
            {country ? (
              <>
                <h2 className="sa-label">State</h2>
                {states === null ? <div className="ops-skel-rows" aria-busy="true"><span className="sr-only">Loading states</span><Skeleton kind="row" count={4} /></div> : (
                  <ul className="sa-rows sa-rows--scroll">
                    {states.map((s) => (
                      <li key={s.code}>
                        <button type="button" className="sa-row" aria-pressed={state?.code === s.code} onClick={() => pickState(s)}>
                          <span>{s.name}</span>
                          {s.areas > 0 ? <small>{s.areas} {s.areas === 1 ? 'area' : 'areas'}</small> : null}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="help m-0">Every state is listed; one that already has an area shows how many.</p>
              </>
            ) : null}
          </section>

          <section className="ops-card" aria-label="City">
            <h2 className="sa-label">{state ? `City in ${state.name}` : 'City'}</h2>
            {!state ? <p className="help m-0">Pick a country and a state first.</p> : (
              <>
                <label className="sr-only" htmlFor={searchId}>Search for a city</label>
                <input id={searchId} className="input" type="search" placeholder="Type a city name" value={q} onChange={(e) => setQ(e.target.value)} />
                {q.trim().length >= 2 && hits === null && !error ? <p className="help m-0" role="status">Searching…</p> : null}
                {hits && hits.length === 0 ? <p className="help m-0" role="status">No city found.</p> : null}
                {hits && hits.length > 0 ? (
                  <ul className="sa-rows">
                    {hits.map((h) => {
                      const on = picked[0]?.ref === h.ref;
                      return (
                        <li key={h.ref}>
                          <button type="button" className="sa-row" aria-pressed={on} disabled={Boolean(h.covered_by)}
                            onClick={() => { setPicked([{ ref: h.ref, name: h.name }]); forget(); }}>
                            <span><b>{h.name}</b> <small>{h.detail}</small></span>
                            <small>{h.covered_by ? `inside ${h.covered_by.name}` : on ? 'Selected' : 'Select →'}</small>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {covered.length > 0 ? (
                  <p className="sa-callout">Already covered: <b>{covered.map((c) => c.name).join(', ')}</b> {covered.length === 1 ? 'is' : 'are'} greyed out here, so two areas never overlap by accident.</p>
                ) : null}
              </>
            )}
            <p className="help m-0">
              US cities come from US Census TIGER/Line (public domain); Indian cities from OpenStreetMap (© OpenStreetMap contributors, ODbL).
            </p>
            <div className="sa-actions">
              <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" disabled={step === 1} onClick={() => setStep(step - 1)}>Back</button>
              <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" disabled={picked.length === 0} onClick={() => setStep(4)}>Next: boundary →</button>
            </div>
          </section>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="sa-cols">
          <section className="sa-mapcol" aria-label="Boundary">
            <div className="sa-mapbar">
              <b>Edit edge</b>
              <Segmented label="Edit edge" value={editing ? 'on' : 'off'} onChange={(v) => setEditing(v === 'on')}
                options={[{ key: 'off', label: 'Off' }, { key: 'on', label: 'On', disabled: !canDrag }]} />
              <button type="button" className="ops-linkbtn" disabled={rings.length === 0} onClick={() => setRings((r) => r.slice(0, -1))}>Undo</button>
              <button type="button" className="ops-linkbtn" disabled={rings.length === 0} onClick={() => setRings([])}>Reset to the official boundary</button>
            </div>
            {shown && !canDrag ? <p className="help m-0">This boundary has several parts, so its edge cannot be dragged.</p> : null}
            {shown ? (
              <ZoneMap key={refs} caption="Boundary of the new area" zones={mapZones} fit={fit} height={520}
                draftRing={editing ? canDrag : null} onDraftRing={editing ? onRing : undefined} credit={draft?.credit} />
            ) : draftError ? (
              <div className="alert-error" role="alert">{draftError}</div>
            ) : (
              <div className="ops-skel-rows" aria-busy="true" aria-live="polite"><span className="sr-only">Loading the boundary</span><Skeleton kind="row" count={6} /></div>
            )}
          </section>

          <section className="ops-card" aria-label="Area details">
            <h2 className="sa-label">Cities in this area</h2>
            <div className="sa-chips">
              {picked.map((p) => (
                <button key={p.ref} type="button" className="sa-chip" onClick={() => removeCity(p.ref)} aria-label={`Remove ${p.name}`}>{p.name} ×</button>
              ))}
              <button type="button" className="sa-chip sa-chip--add" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>+ Add nearby cities</button>
            </div>
            {adding ? (
              nearby === null ? <p className="help m-0" role="status">Looking for nearby cities…</p>
                : nearby.length === 0 ? <p className="help m-0">No nearby city left to add.</p> : (
                  <ul className="sa-rows sa-rows--scroll">
                    {nearby.filter((c) => !picked.some((p) => p.ref === c.ref)).map((c) => (
                      <li key={c.ref}>
                        <button type="button" className="sa-row" disabled={Boolean(c.covered_by)} onClick={() => addCity(c)}>
                          <span><b>{c.name}</b> {typeof c.distance_km === 'number' ? <small>{c.distance_km} km away</small> : null}</span>
                          <small>{c.covered_by ? `inside ${c.covered_by.name}` : 'Add'}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                )
            ) : <p className="help m-0">Their boundaries merge into one area.</p>}

            {draftError && shown ? <div className="alert-error" role="alert">{draftError}</div> : null}
            {draft ? (
              <>
                <WorkedOut rows={[
                  ['Name', sent.name ?? draft.values.name],
                  ['Code', <span key="c" className="ops-code">{sent.code ?? draft.values.code}</span>],
                  ['Inside', draft.values.parent ? String(draft.values.parent) : `${state?.name} (market)`],
                  ['Currency', sent.currency ?? draft.values.currency],
                  ['Timezone', sent.timezone_name ?? draft.values.timezone_name],
                  ['Distance', distanceWord(sent.distance_unit ?? draft.values.distance_unit)],
                  ['Tax', taxWord(sent.tax_mode ?? draft.values.tax_mode, draft.values.country, state?.name ?? draft.values.state_code)],
                  ['Size', `${draft.area_km2.toLocaleString('en')} km² · ${draft.vertex_count.toLocaleString('en')} points`],
                  ['Priority', 'Automatic (smaller areas win)'],
                ]} />
                {draft.new_city_node ? <p className="help m-0">This city is not set up yet; it is added as a draft city with the area.</p> : null}
                <Advanced values={overrides} onChange={setOverrides} reason={overrideReason} onReason={setOverrideReason} needsReason={needsReason} />
                {draft.problems.map((p) => <div key={p.code} className="ops-note ops-note--warn" role="alert">{p.message}</div>)}
              </>
            ) : null}
            <p className="help m-0">Per-trip fees stay on fare cards, not here.</p>
            <div className="sa-actions">
              <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => setStep(3)}>Back</button>
              <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" disabled={!ready} onClick={() => setStep(5)}>Save and preview impact →</button>
            </div>
          </section>
        </div>
      ) : null}

      {step === 5 && body && draft ? (
        <>
          <p className="m-0"><b>{sent.name ?? draft.values.name}</b> <span className="ops-code muted">{sent.code ?? draft.values.code}</span> · {draft.area_km2.toLocaleString('en')} km²</p>
          <SendPanel
            preview={preview} error={previewError}
            blocked={!fresh ? 'Updating the boundary…' : null}
            send={(reason) => areaApi.create({ ...body, reason, ...(overriding ? { overrides: sent, override_reason: overrideReason.trim() } : {}) })}
          />
          <div className="sa-actions">
            <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => setStep(4)}>Back to the boundary</button>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Advanced({ values, onChange, reason, onReason, needsReason }: {
  values: Overrides; onChange: (v: Overrides) => void; reason: string; onReason: (v: string) => void; needsReason: boolean;
}) {
  const id = useId();
  const field = (key: keyof Overrides, label: string, options?: [string, string][]) => (
    <div key={key}>
      <label className="ops-form__label" htmlFor={`${id}-${key}`}>{label}</label>
      {options ? (
        <select id={`${id}-${key}`} className="input" value={values[key] ?? ''} onChange={(e) => onChange({ ...values, [key]: e.target.value })}>
          <option value="">As worked out</option>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : (
        <input id={`${id}-${key}`} className="input" value={values[key] ?? ''} placeholder="As worked out"
          onChange={(e) => onChange({ ...values, [key]: key === 'code' || key === 'currency' ? e.target.value.toUpperCase() : e.target.value })} />
      )}
    </div>
  );
  return (
    <details className="sa-advanced">
      <summary>Advanced (rare): change name, code, currency, timezone, distance or tax</summary>
      <div className="sa-advanced__grid">
        {field('name', 'Name')}
        {field('code', 'Code')}
        {field('currency', 'Currency')}
        {field('timezone_name', 'Timezone')}
        {field('distance_unit', 'Distance', [['km', 'Kilometres'], ['mi', 'Miles']])}
        {field('tax_mode', 'Tax', [['inclusive', 'Included in the fare'], ['additive', 'Added on top']])}
      </div>
      <label className="ops-form__label" htmlFor={`${id}-why`}>Reason for the override</label>
      <input id={`${id}-why`} className="input" value={reason} onChange={(e) => onReason(e.target.value)} />
      {needsReason ? <p className="help m-0" role="status">Say why you are changing what was worked out.</p> : null}
    </details>
  );
}
