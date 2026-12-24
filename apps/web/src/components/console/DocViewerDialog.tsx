'use client';

import { useEffect, useState } from 'react';
import { ApiError, apiDownload } from '@/lib/api';
import { Drawer } from '@/components/console/ui';
import { DocViewer, type DocSource } from '@/components/console/DocViewer';

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; source: DocSource };

/**
 * A document in the console viewer, fetched on open through the signed-in API (the server checks
 * the permission, audits the view and streams the file: never a storage link). "Open in new tab"
 * stays as the secondary action.
 */
export function DocViewerDialog({ path, title, onClose }: { path: string; title: string; onClose: () => void }) {
  const [state, setState] = useState<State>({ status: 'loading' });

  useEffect(() => {
    let live = true;
    let url: string | null = null;
    setState({ status: 'loading' });
    apiDownload(path).then(({ blob }) => {
      url = URL.createObjectURL(blob);
      if (live) setState({ status: 'ready', source: { url, pdf: blob.type === 'application/pdf', blob } });
    }).catch((err) => {
      if (live) setState({ status: 'error', message: err instanceof ApiError && err.fromServer ? err.message : 'The document could not be opened.' });
    });
    return () => { live = false; if (url) { const u = url; setTimeout(() => URL.revokeObjectURL(u), 60_000); } };
  }, [path]);

  const ready = state.status === 'ready' ? state.source : null;
  return (
    <Drawer open wide title={title} onClose={onClose}
      footer={<>
        {ready ? (
          <button type="button" className="sg-btn sg-btn--secondary sg-btn--sm" onClick={() => window.open(ready.url, '_blank', 'noopener')}>Open in new tab</button>
        ) : null}
        <button type="button" className="sg-btn sg-btn--primary sg-btn--sm" onClick={onClose}>Close</button>
      </>}>
      {state.status === 'loading' ? <p className="docv__note" aria-busy="true">Opening the document…</p> : null}
      {state.status === 'error' ? <p className="alert-error" role="alert">{state.message}</p> : null}
      {ready ? <DocViewer className="docv--drawer" source={ready} label={title} /> : null}
    </Drawer>
  );
}
