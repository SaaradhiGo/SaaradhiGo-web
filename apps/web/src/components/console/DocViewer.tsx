'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The console's document viewer (round 14). Images fit the viewer (object-fit: contain) and zoom
 * from "fit" up; PDFs render page by page on canvases scaled to the viewer's width. Both take the
 * bytes the signed-in API streamed (a blob: URL, and for PDFs the Blob itself because the CSP does
 * not let the page fetch() a blob: URL), never a storage link. pdf.js and its worker are bundled
 * with the app: no CDN, and the worker is a same-origin chunk ('self' in worker-src).
 */
export type DocSource = { url: string; pdf: boolean; blob?: Blob };

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 4;
export const ZOOM_STEP = 0.5;
export const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, +z.toFixed(2)));

export function DocViewer({ source, label, rotation = 0, onBroken, className = '' }: {
  source: DocSource; label: string; rotation?: number; onBroken?: (url: string) => void; className?: string;
}) {
  const [zoom, setZoom] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [pages, setPages] = useState<number | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = failedUrl === source.url;

  useEffect(() => { setZoom(1); }, [source.url]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stage.current;
    if (!el || zoom <= 1 || e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    el.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = stage.current;
    if (!el || !drag.current) return;
    el.scrollLeft = drag.current.left - (e.clientX - drag.current.x);
    el.scrollTop = drag.current.top - (e.clientY - drag.current.y);
  };
  const endDrag = () => { drag.current = null; };
  const onWheel = (e: React.WheelEvent) => {
    if (!e.ctrlKey) return; // plain wheel scrolls; Ctrl+wheel (and trackpad pinch) zooms
    setZoom((z) => clampZoom(z - Math.sign(e.deltaY) * ZOOM_STEP));
  };

  const zoomIn = () => setZoom((z) => clampZoom(z + ZOOM_STEP));
  const zoomOut = () => setZoom((z) => clampZoom(z - ZOOM_STEP));
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomIn(); }
    else if (e.key === '-') { e.preventDefault(); zoomOut(); }
    else if (e.key === '0') { e.preventDefault(); setZoom(1); }
  };

  return (
    <div className={`docv ${className}`.trim()}>
      <div className="docv__bar" role="group" aria-label="Zoom">
        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={zoomOut} disabled={zoom <= ZOOM_MIN}>Zoom out</button>
        <span className="docv__zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={zoomIn} disabled={zoom >= ZOOM_MAX}>Zoom in</button>
        <button type="button" className="sg-btn sg-btn--ghost sg-btn--sm" onClick={() => setZoom(1)} disabled={zoom === 1}>Fit</button>
        {source.pdf && pages ? <span className="docv__pages">{pages} page{pages === 1 ? '' : 's'}</span> : null}
      </div>
      <div
        ref={stage} className={`docv__stage${zoom > 1 ? ' docv__stage--zoomed' : ''}`} tabIndex={0} role="group"
        aria-label={`${label}: arrow keys scroll, plus and minus zoom, 0 fits`}
        onKeyDown={onKey} onWheel={onWheel}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={endDrag} onPointerCancel={endDrag}
      >
        {failed ? (
          <p className="docv__note" role="alert">This file cannot be shown here.</p>
        ) : source.pdf ? (
          <PdfPages source={source} label={label} zoom={zoom} stage={stage} onPages={setPages} onFail={() => setFailedUrl(source.url)} />
        ) : (
          // A blob: URL of the bytes the API streamed: next/image cannot optimise it.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="docv__img" src={source.url} alt={label} draggable={false}
            style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%`, transform: rotation ? `rotate(${rotation}deg)` : undefined }}
            onError={() => { if (onBroken) onBroken(source.url); else setFailedUrl(source.url); }}
          />
        )}
      </div>
    </div>
  );
}

type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: unknown) => { promise: Promise<void>; cancel?: () => void } };
type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; destroy?: () => Promise<void> | void };

function PdfPages({ source, label, zoom, stage, onPages, onFail }: {
  source: DocSource; label: string; zoom: number; stage: React.RefObject<HTMLDivElement | null>;
  onPages: (n: number | null) => void; onFail: () => void;
}) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const canvases = useRef<Array<HTMLCanvasElement | null>>([]);

  useEffect(() => {
    let live = true;
    let loaded: PdfDoc | null = null;
    onPages(null);
    (async () => {
      try {
        if (!source.blob) throw new Error('no bytes');
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
        const data = new Uint8Array(await new Response(source.blob).arrayBuffer());
        loaded = (await pdfjs.getDocument({ data }).promise) as unknown as PdfDoc;
        if (!live) { void loaded.destroy?.(); return; }
        setDoc(loaded);
        onPages(loaded.numPages);
      } catch { if (live) onFail(); }
    })();
    return () => { live = false; setDoc(null); void loaded?.destroy?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source.url, source.blob]);

  useEffect(() => {
    if (!doc) return;
    let live = true;
    const tasks: Array<{ cancel?: () => void }> = [];
    const width = (stage.current?.clientWidth || 600) * zoom;
    (async () => {
      for (let n = 1; n <= doc.numPages && live; n += 1) {
        const page = await doc.getPage(n);
        const canvas = canvases.current[n - 1];
        if (!live || !canvas) return;
        const base = page.getViewport({ scale: 1 });
        const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
        const viewport = page.getViewport({ scale: (width / base.width) * dpr });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        canvas.style.width = `${width}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        const task = page.render({ canvasContext: ctx, viewport });
        tasks.push(task);
        try { await task.promise; } catch { /* cancelled by a zoom change */ }
      }
    })();
    return () => { live = false; tasks.forEach((t) => t.cancel?.()); };
  }, [doc, zoom, stage]);

  if (!doc) return <p className="docv__note" aria-busy="true">Opening the document…</p>;
  return (
    <div className="docv__pdf">
      {Array.from({ length: doc.numPages }, (_, i) => (
        <figure key={i} className="docv__page">
          <canvas ref={(el) => { canvases.current[i] = el; }} role="img" aria-label={`${label}, page ${i + 1} of ${doc.numPages}`} />
          <figcaption>Page {i + 1} of {doc.numPages}</figcaption>
        </figure>
      ))}
    </div>
  );
}
