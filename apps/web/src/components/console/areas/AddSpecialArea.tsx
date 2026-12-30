'use client';

import { useEffect, useId, useMemo, useState } from 'react';

import { Skeleton } from '@/components/console/ui';
import { ZoneMap, type MapZone } from '@/components/console/zones/ZoneMap';
import {
  SPECIAL_KINDS, areaApi, radiusWord, type AreaPreview, type DraftBody, type PlaceHit, type SpecialKind,
} from '@/lib/areaBuilder';
import { outerRings, type Zone } from '@/lib/zones';
import { SendPanel } from './SendPanel';
import { Segmented, WorkedOut, serverMessage } from './parts';
import { useDraft } from './useDraft';

/** A special area (airport, station, bus stand) inside a city: where its own charges apply. */
export function AddSpecialArea({ parent }: { parent: Zone }) {
  const [kind, setKind] = useState<SpecialKind>('airport');
  const [q, setQ] = useState('');
  const [places, setPlaces] = useState<PlaceHit[] | null>(null);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [credit, setCredit] = useState('');
  const [place, setPlace] = useState<PlaceHit | null>(null);
  const [shape, setShape] = useState<'boundary' | 'circle'>('boundary');
  const [radius, setRadius] = useState(2000);
  const [extending, setExtending] = useState(false);
  const [asked, setAsked] = useState(false);
  const [preview, setPreview] = useState<AreaPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const searchId = useId();
  const radiusId = useId();

  useEffect(() => {
    let live = true;
    setPlaces(null); setPlaceError(null);
    const t = setTimeout(() => {
      areaApi.places(parent.id, kind, q.trim())
        .then((r) => { if (live) { setPlaces(r.places); setCredit(r.credit); } })
        .catch((err) => { if (live) { setPlaces([]); setPlaceError(serverMessage(err, 'We could not search for places.')); } });
    }, q ? 400 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [parent.id, kind, q]);

  const body = useMemo<DraftBody | null>(() => (place ? {
    kind: 'special', zone: parent.id, special_kind: kind, place_ref: place.ref, shape,
    ...(shape === 'circle' ? { radius_m: radius } : {}),
    // Extending is sent to draft/ too: the server then checks the extended area and drops
    // its "outside" problem, so Save unlocks only for an extension it accepts.
    ...(extending ? { extend_parent: true } : {}),
  } : null), [parent.id, kind, place, shape, radius, extending]);
  const { draft, error: draftError, fresh } = useDraft(body);

  const special = draft?.special ?? null;
  const outside = Boolean(special && !special.inside);
  const extend = outside && extending ? special!.extend : null;
  const ready = Boolean(draft) && fresh && draft!.problems.length === 0 && (!outside || Boolean(extend));

  // A change to what would be sent withdraws the preview.
  const sendKey = body ? JSON.stringify({ ...body, ...(extend ? { extend_parent: true } : {}) }) : '';
  useEffect(() => { setAsked(false); }, [sendKey]);
  useEffect(() => {
    if (!asked || !sendKey) return undefined;
    let live = true;
    setPreview(null); setPreviewError(null);
    areaApi.preview(JSON.parse(sendKey))
      .then((r) => { if (live) setPreview(r); })
      .catch((err) => { if (live) setPreviewError(serverMessage(err, 'Try again in a moment.')); });
    return () => { live = false; };
  }, [asked, sendKey]);

  const choose = (p: PlaceHit) => {
    setPlace(p); setExtending(false);
    setShape(p.has_boundary ? 'boundary' : 'circle');
  };

  const mapZones = useMemo<MapZone[]>(() => [
    { key: parent.code, label: parent.name, rings: outerRings(parent.polygon_geojson), tone: 'area' },
    ...(extend ? [{ key: 'extended', label: `${extend.zone_name} extended`, rings: outerRings(extend.geometry), tone: 'proposed' as const }] : []),
    ...(draft ? [{ key: draft.values.code, label: draft.values.name, rings: outerRings(draft.geometry), tone: 'special' as const }] : []),
  ], [parent, extend, draft]);
  const fit = useMemo(() => (draft
    ? [...outerRings(draft.geometry), ...(extend ? outerRings(extend.geometry) : [])]
    : outerRings(parent.polygon_geojson)), [draft, extend, parent]);

  return (
    <div className="sa-flow">
      <div className="sa-cols sa-cols--special">
        <section className="ops-card" aria-label="Special area">
          <h2 className="sa-label">Kind</h2>
          <Segmented label="Kind" value={kind} options={SPECIAL_KINDS}
            onChange={(k) => { setKind(k); setPlace(null); setQ(''); setExtending(false); }} />
          <h2 className="sa-label">Place</h2>
          <label className="sr-only" htmlFor={searchId}>Search for the place</label>
          <input id={searchId} className="input" type="search" placeholder="Search the place" value={q} onChange={(e) => setQ(e.target.value)} />
          {places === null ? <p className="help m-0" role="status">Searching…</p> : null}
          {placeError ? <div className="alert-error" role="alert">{placeError}</div> : null}
          {places && places.length === 0 && !placeError ? <p className="help m-0" role="status">No place found.</p> : null}
          {places && places.length > 0 ? (
            <ul className="sa-rows sa-rows--scroll">
              {places.map((p) => (
                <li key={p.ref}>
                  <button type="button" className="sa-row" aria-pressed={place?.ref === p.ref} onClick={() => choose(p)}>
                    <span><b>{p.name}</b> <small>{p.detail}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {place ? (
            <>
              <h2 className="sa-label">Shape</h2>
              <Segmented label="Shape" value={shape} onChange={setShape}
                options={[{ key: 'boundary', label: 'Official boundary', disabled: !place.has_boundary }, { key: 'circle', label: 'Circle' }]} />
              {!place.has_boundary ? <p className="help m-0">The map has no boundary for this place, so it is a circle.</p> : null}
              {shape === 'circle' ? (
                <div>
                  <label className="ops-form__label" htmlFor={radiusId}>Radius</label>
                  <input id={radiusId} className="sa-range" type="range" min={200} max={5000} step={100} value={radius}
                    aria-valuetext={radiusWord(radius)} onChange={(e) => setRadius(Number(e.target.value))} />
                  <p className="sa-range__marks"><span>200 m</span><b>{radiusWord(radius)}</b><span>5 km</span></p>
                </div>
              ) : null}
            </>
          ) : null}

          {draftError ? <div className="alert-error" role="alert">{draftError}</div> : null}
          {place && !draft && !draftError ? <div className="ops-skel-rows" aria-busy="true"><span className="sr-only">Loading the boundary</span><Skeleton kind="row" count={3} /></div> : null}
          {draft && place ? (
            <>
              {outside ? (
                <div className="sa-callout" role="alert">
                  <b>{place.name} is outside {special!.parent.name}</b>
                  {special!.extend ? (
                    <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" aria-pressed={extending} onClick={() => setExtending((e) => !e)}>
                      Extend {special!.parent.name} to include it
                    </button>
                  ) : <span>Pick a place inside it.</span>}
                  {extend ? <span>{extend.zone_name} grows by {extend.added_km2.toLocaleString('en')} km² (dashed on the map).</span> : null}
                </div>
              ) : null}
              <WorkedOut rows={[
                ['Name', draft.values.name],
                ['Code', <span key="c" className="ops-code">{draft.values.code}</span>],
                ['Inside', `${special?.parent.name ?? parent.name}${outside ? (extend ? ' (extended)' : '') : ' (found from the map)'}`],
                ['Priority', `Wins over ${special?.parent.name ?? parent.name} (smaller)`],
                ['Size', `${draft.area_km2.toLocaleString('en')} km²`],
              ]} />
              {draft.problems.map((p) => <div key={p.code} className="ops-note ops-note--warn" role="alert">{p.message}</div>)}
            </>
          ) : null}
          <div className="sa-actions">
            <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" disabled={!ready} onClick={() => setAsked(true)}>Save and preview impact →</button>
          </div>
        </section>

        <section className="sa-mapcol" aria-label="Map">
          <ZoneMap key={`${place?.ref ?? ''}-${extend ? 'x' : ''}`} caption={`Special area in ${parent.name}`} zones={mapZones} fit={fit} height={480}
            credit={draft?.credit ?? (credit || undefined)} />
          {extend ? <p className="help m-0">Solid: the current areas. Dashed: {extend.zone_name} extended.</p> : null}
        </section>
      </div>

      {asked && body ? (
        <SendPanel preview={preview} error={previewError}
          send={(reason) => areaApi.create({ ...body, ...(extend ? { extend_parent: true } : {}), reason })} />
      ) : null}
    </div>
  );
}
