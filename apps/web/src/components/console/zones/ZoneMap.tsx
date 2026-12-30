'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { loadGoogleMaps, mapsConfigured } from '@/lib/googleMaps';
import { mapStyles, readMapPalette } from '@/lib/mapStyle';
import { boundsOf, makeProjector, ringPath, type Position } from '@/lib/zones';

/**
 * The map of zones: Google Maps when the build has a browser key, a scaled SVG outline
 * when it does not.
 *
 * ONE MAP VENDOR. This reuses the Google Maps JS the console already loads
 * (`lib/googleMaps.ts`, the referrer-restricted browser key). It adds no other tile
 * provider and no npm package, and it does NOT use the Drawing library (deprecated and
 * removed): the editable draft is a plain `google.maps.Polygon` with `editable: true`.
 *
 * WITHOUT A KEY THE PAGE STILL WORKS. A build with no `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY`
 * draws every polygon as an outline scaled to fit (north up), clickable to test a point, with
 * the draft's corners draggable when there are few. It says so, in a line under the map.
 */

export type MapTone = 'live' | 'inactive' | 'selected' | 'compare' | 'area' | 'special' | 'proposed';

/** Without a map key, outlines up to this many corners can be dragged; above it they are view-only. */
export const SVG_DRAG_MAX = 80;

export type MapZone = {
  key: string;
  label: string;
  rings: Position[][];
  tone: MapTone;
};

export type PointMark = { lat: number; lng: number } | null;

const W = 720;
const H = 420;

type Props = {
  zones: MapZone[];
  /** The draft's outline (open ring), drawn editable on Google Maps. */
  draftRing?: Position[] | null;
  /** Called with the new open ring when a corner is dragged, added or removed. */
  onDraftRing?: (ring: Position[]) => void;
  /** A tested point. */
  point?: PointMark;
  /** A click on the map (not on a zone) when point testing is on. */
  onPoint?: (lat: number, lng: number) => void;
  /** A click on a zone. */
  onZone?: (key: string) => void;
  caption: string;
  height?: number;
  /** Rings that decide the view (the zone being looked at or drawn); the rest is context, clipped. */
  fit?: Position[][] | null;
  /** The boundary data's credit line (OpenStreetMap or US Census). */
  credit?: string;
};

export function ZoneMap(props: Props) {
  // Whether Google Maps can be used is decided once the library has loaded; until then (and
  // when there is no key, or the key is refused) the outline is shown.
  const [live, setLive] = useState(false);
  useEffect(() => {
    if (!mapsConfigured()) return;
    let cancelled = false;
    void loadGoogleMaps().then((ok) => { if (!cancelled) setLive(ok); });
    const w = window as typeof window & { gm_authFailure?: () => void };
    const previous = w.gm_authFailure;
    w.gm_authFailure = () => { setLive(false); previous?.(); };
    return () => { cancelled = true; w.gm_authFailure = previous; };
  }, []);

  return live ? <GoogleZoneMap {...props} /> : <OutlineZoneMap {...props} />;
}

// ---------------------------------------------------------------------------
// The scaled outline
// ---------------------------------------------------------------------------

function OutlineZoneMap({ zones, draftRing: given, onDraftRing, point, onPoint, onZone, caption, fit, credit }: Props) {
  // A corner being dragged: its new outline, and the view held still until it is let go.
  const [drag, setDrag] = useState<{ i: number; ring: Position[]; projector: ReturnType<typeof makeProjector> } | null>(null);
  const draftRing = drag?.ring ?? given;
  const canDrag = Boolean(onDraftRing && given && given.length <= SVG_DRAG_MAX);
  const rings = useMemo(() => {
    const all: Position[][] = zones.flatMap((z) => z.rings);
    if (draftRing && draftRing.length >= 3) all.push(draftRing);
    return all;
  }, [zones, draftRing]);
  const bounds = useMemo(() => {
    const focus = [...(fit ?? []), ...(draftRing && draftRing.length >= 3 ? [draftRing] : [])];
    const b = boundsOf(focus.length ? focus : rings);
    if (!b || !focus.length) return b;
    const padLng = (b.maxLng - b.minLng) * 0.6 || 0.01;
    const padLat = (b.maxLat - b.minLat) * 0.6 || 0.01;
    return { minLng: b.minLng - padLng, maxLng: b.maxLng + padLng, minLat: b.minLat - padLat, maxLat: b.maxLat + padLat };
  }, [rings, fit, draftRing]);
  const fitted = useMemo(() => (bounds ? makeProjector(bounds, W, H, 28) : null), [bounds]);
  const projector = drag?.projector ?? fitted;

  function move(e: React.PointerEvent<SVGSVGElement>) {
    if (!drag) return;
    const box = e.currentTarget.getBoundingClientRect();
    // The SVG keeps its shape inside the box, so undo the letterboxing before unprojecting.
    const k = Math.min(box.width / W, box.height / H) || 1;
    const x = (e.clientX - box.left - (box.width - W * k) / 2) / k;
    const y = (e.clientY - box.top - (box.height - H * k) / 2) / k;
    const { lat, lng } = drag.projector.unproject(x, y);
    setDrag({ ...drag, ring: drag.ring.map((p, i) => (i === drag.i ? [lng, lat] : p)) });
  }
  function drop() {
    if (!drag) return;
    if (drag.ring !== given) onDraftRing?.(drag.ring);
    setDrag(null);
  }
  function nudge(e: React.KeyboardEvent, i: number) {
    const by: Record<string, [number, number]> = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] };
    const d = by[e.key];
    if (!d || !projector || !given) return;
    e.preventDefault();
    const { x, y } = projector.project(given[i]);
    const { lat, lng } = projector.unproject(x + d[0], y + d[1]);
    onDraftRing?.(given.map((p, j) => (j === i ? [lng, lat] : p)));
  }

  if (!bounds || !projector) {
    return (
      <div className="zn-map">
        <p className="zn-map__empty">Nothing to draw yet.</p>
      </div>
    );
  }

  function click(e: React.MouseEvent<SVGSVGElement>) {
    if (!onPoint || !projector) return;
    const svg = e.currentTarget;
    const box = svg.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * W;
    const y = ((e.clientY - box.top) / box.height) * H;
    const { lat, lng } = projector.unproject(x, y);
    onPoint(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
  }

  const mark = point ? projector.project([point.lng, point.lat]) : null;
  return (
    <figure className="zn-map">
      <svg
        className="zn-svg" viewBox={`0 0 ${W} ${H}`} role="group" aria-label={caption}
        onClick={click} onPointerMove={move} onPointerUp={drop} onPointerLeave={drop}
      >
        {zones.map((z) => z.rings.map((ring, i) => (
          <path
            key={`${z.key}-${i}`} d={ringPath(ring, projector)}
            className={`zn-poly zn-poly--${z.tone}`}
            role={onZone ? 'button' : undefined} tabIndex={onZone ? 0 : undefined}
            aria-label={onZone ? `${z.label}${z.tone === 'inactive' ? ', inactive' : ''}. Open this zone.` : undefined}
            onClick={onZone ? (e) => { e.stopPropagation(); onZone(z.key); } : undefined}
            onKeyDown={onZone ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onZone(z.key); } } : undefined}
          >
            {onZone ? null : <title>{z.label}</title>}
          </path>
        )))}
        {zones.filter((z) => z.rings[0]).map((z) => {
          const c = centroid(z.rings[0], projector);
          if (c.x < 20 || c.x > W - 20 || c.y < 12 || c.y > H - 12) return null;
          return <text key={`t-${z.key}`} x={c.x} y={c.y} className="zn-label" textAnchor="middle">{z.key}</text>;
        })}
        {draftRing && draftRing.length >= 3 ? (
          <>
            <path d={ringPath(draftRing, projector)} className="zn-poly zn-poly--draft" />
            {draftRing.map((p, i) => {
              const { x, y } = projector.project(p);
              return (
                <circle
                  key={i} cx={x} cy={y} r={canDrag ? 8 : 4.5} className={`zn-vertex${canDrag ? ' zn-vertex--drag' : ''}`}
                  tabIndex={canDrag ? 0 : undefined} aria-label={canDrag ? `Corner ${i + 1}: drag, or move with the arrow keys` : undefined}
                  onPointerDown={canDrag && given ? (e) => { e.preventDefault(); setDrag({ i, ring: given, projector }); } : undefined}
                  onKeyDown={canDrag ? (e) => nudge(e, i) : undefined}
                ><title>{`Corner ${i + 1}`}</title></circle>
              );
            })}
          </>
        ) : null}
        {mark ? <circle cx={mark.x} cy={mark.y} r={6} className="zn-point"><title>Tested point</title></circle> : null}
      </svg>
      <figcaption className="zn-map__note">
        Outlines to scale, north up. No map key is configured here, so there is no street map
        {onPoint ? '; click anywhere to test a point' : ''}.
        {onDraftRing ? (canDrag ? ' Drag a point to move the edge.' : ' This edge has too many points to drag without the map key, so it is view-only.') : ''}
        {credit ? <span className="zn-map__credit">{credit}</span> : null}
      </figcaption>
    </figure>
  );
}

function centroid(ring: Position[], p: ReturnType<typeof makeProjector>) {
  const pts = ring.map((r) => p.project(r));
  return {
    x: pts.reduce((s, q) => s + q.x, 0) / pts.length,
    y: pts.reduce((s, q) => s + q.y, 0) / pts.length,
  };
}

// ---------------------------------------------------------------------------
// Google Maps
// ---------------------------------------------------------------------------

type Overlay = { setMap: (m: unknown) => void };

function GoogleZoneMap({ zones, draftRing, onDraftRing, point, onPoint, onZone, caption, height = 420, fit, credit }: Props) {
  const host = useRef<HTMLDivElement | null>(null);
  const map = useRef<unknown>(null);
  const overlays = useRef<Overlay[]>([]);
  const draftPoly = useRef<unknown>(null);
  const fitted = useRef(false);
  const lastFit = useRef('');
  const [themeTick, setThemeTick] = useState(0);
  // Handlers are read through refs so a re-render never rebuilds the map.
  const onDraft = useRef(onDraftRing);
  const onPt = useRef(onPoint);
  const onZ = useRef(onZone);
  onDraft.current = onDraftRing;
  onPt.current = onPoint;
  onZ.current = onZone;

  useEffect(() => {
    const observer = new MutationObserver(() => setThemeTick((n) => n + 1));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  // The existing zones and the tested point.
  useEffect(() => {
    const g = (window as unknown as { google?: any }).google;
    if (!g?.maps || !host.current) return;
    const palette = readMapPalette();
    if (!map.current) {
      map.current = new g.maps.Map(host.current, {
        center: { lat: 20.5, lng: 78.9 }, zoom: 5, disableDefaultUI: true, zoomControl: true,
        gestureHandling: 'cooperative', clickableIcons: false, styles: mapStyles(palette),
      });
      (map.current as any).addListener('click', (e: any) => {
        if (onPt.current && e.latLng) onPt.current(Number(e.latLng.lat().toFixed(6)), Number(e.latLng.lng().toFixed(6)));
      });
    } else {
      (map.current as any).setOptions({ styles: mapStyles(palette) });
    }
    const m = map.current as any;
    for (const o of overlays.current) o.setMap(null);
    overlays.current = [];

    const bounds = new g.maps.LatLngBounds();
    const colour = (tone: MapTone) => (tone === 'live' ? palette.pickup
      : tone === 'selected' || tone === 'area' || tone === 'proposed' ? palette.gold
        : tone === 'special' ? palette.special : tone === 'compare' ? palette.surface : palette.label);
    for (const z of zones) {
      for (const ring of z.rings) {
        const path = ring.map(([lng, lat]) => ({ lat, lng }));
        if (z.tone === 'proposed') {
          // Google polygons have no dashed stroke; a dashed polyline does it.
          overlays.current.push(new g.maps.Polyline({
            path: [...path, path[0]], map: m, strokeOpacity: 0, zIndex: 4,
            icons: [{ icon: { path: 'M 0,-1 0,1', strokeColor: colour(z.tone), strokeOpacity: 1, scale: 3 }, offset: '0', repeat: '12px' }],
          }));
          continue;
        }
        const poly = new g.maps.Polygon({
          paths: path, map: m, clickable: Boolean(onZ.current),
          strokeColor: colour(z.tone), strokeOpacity: z.tone === 'inactive' ? 0.6 : 0.95,
          strokeWeight: z.tone === 'selected' ? 3 : 2, fillColor: colour(z.tone),
          fillOpacity: z.tone === 'selected' ? 0.2 : z.tone === 'compare' ? 0 : 0.12, zIndex: z.tone === 'selected' ? 2 : 1,
        });
        poly.addListener('click', (e: any) => {
          if (onZ.current) onZ.current(z.key);
          else if (onPt.current && e.latLng) onPt.current(Number(e.latLng.lat().toFixed(6)), Number(e.latLng.lng().toFixed(6)));
        });
        overlays.current.push(poly);
        if (!fit || fit.length === 0) for (const p of path) bounds.extend(p);
      }
    }
    for (const ring of fit ?? []) for (const [lng, lat] of ring) bounds.extend({ lat, lng });
    if (point) {
      overlays.current.push(new g.maps.Marker({
        position: { lat: point.lat, lng: point.lng }, map: m, title: 'Tested point', zIndex: 9,
        icon: { path: g.maps.SymbolPath.CIRCLE, scale: 7, fillColor: palette.gold, fillOpacity: 1,
          strokeColor: palette.noir, strokeWeight: 2 },
      }));
    }
    // Fit once, and again whenever the area to fit changes (a city added to a service area
    // grows the outline; without this the new part could sit off the edge of the map).
    const fitKey = fit && fit.length ? JSON.stringify(bounds.toJSON()) : '';
    if (!bounds.isEmpty() && (!fitted.current || (fitKey && fitKey !== lastFit.current))) {
      m.fitBounds(bounds, 40);
      fitted.current = true;
      lastFit.current = fitKey;
    }
  }, [zones, point, themeTick, fit]);

  // The draft: ONE editable polygon, created once and then kept in step with the ring.
  const watched = useRef<unknown>(null);
  useEffect(() => {
    const g = (window as unknown as { google?: any }).google;
    const m = map.current as any;
    if (!g?.maps || !m) return;
    const palette = readMapPalette();
    const ring = draftRing && draftRing.length >= 3 ? draftRing : null;
    if (!ring) {
      (draftPoly.current as any)?.setMap(null);
      draftPoly.current = null;
      return;
    }
    const path = ring.map(([lng, lat]) => ({ lat, lng }));
    // `setPath` swaps the path object, so the listeners are attached again each time.
    const watch = (poly: any) => {
      const p = poly.getPath();
      if (watched.current === p) return;
      watched.current = p;
      const read = () => {
        const pts = (p.getArray() as any[]).map((ll) => [ll.lng(), ll.lat()] as Position);
        onDraft.current?.(pts);
      };
      p.addListener('set_at', read);
      p.addListener('insert_at', read);
      p.addListener('remove_at', read);
    };
    if (!draftPoly.current) {
      const poly = new g.maps.Polygon({
        paths: path, map: m, editable: Boolean(onDraft.current), draggable: false, zIndex: 5,
        strokeColor: palette.gold, strokeOpacity: 1, strokeWeight: 3, fillColor: palette.gold, fillOpacity: 0.18,
      });
      watch(poly);
      draftPoly.current = poly;
      if (!fitted.current) {
        const bounds = new g.maps.LatLngBounds();
        for (const q of path) bounds.extend(q);
        if (!bounds.isEmpty()) m.fitBounds(bounds, 60);
      }
      return;
    }
    // Undo or reset: replace the path only if it really differs (an echo of a
    // drag must not reset the vertex being dragged).
    const poly = draftPoly.current as any;
    const current = (poly.getPath().getArray() as any[]).map((ll) => [ll.lng(), ll.lat()]);
    const same = current.length === ring.length
      && current.every((c, i) => Math.abs(c[0] - ring[i][0]) < 1e-9 && Math.abs(c[1] - ring[i][1]) < 1e-9);
    if (!same) { poly.setPath(path); watch(poly); }
  }, [draftRing, themeTick]);

  useEffect(() => () => {
    for (const o of overlays.current) o.setMap(null);
    (draftPoly.current as any)?.setMap(null);
  }, []);

  return (
    <figure className="zn-map">
      <div ref={host} className="zn-map__host" style={{ height }} role="region" aria-label={caption} />
      <figcaption className="zn-map__note">
        {onDraftRing ? 'Drag a corner to move it; drag the small midpoint handle on an edge to add one. ' : ''}
        {onPoint ? 'Click the map to test a point.' : ''}
        {credit ? <span className="zn-map__credit">{credit}</span> : null}
      </figcaption>
    </figure>
  );
}
