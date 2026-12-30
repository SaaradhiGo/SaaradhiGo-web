'use client';

import { useEffect, useRef, useState } from 'react';

import { areaApi, type DraftBody, type DraftResult } from '@/lib/areaBuilder';
import { serverMessage } from './parts';

/** `draft/` for the current choices. A later answer never loses to an earlier one. */
export function useDraft(body: DraftBody | null) {
  const key = body ? JSON.stringify(body) : '';
  const [state, setState] = useState<{ key: string; draft: DraftResult | null; error: string | null }>({ key: '', draft: null, error: null });
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    if (!key) { setState({ key: '', draft: null, error: null }); return undefined; }
    const t = setTimeout(() => {
      areaApi.draft(JSON.parse(key) as DraftBody)
        .then((draft) => { if (mine === seq.current) setState({ key, draft, error: null }); })
        .catch((err) => {
          if (mine === seq.current) setState({ key, draft: null, error: serverMessage(err, 'We could not load the boundary. Try again.') });
        });
    }, 250);
    return () => clearTimeout(t);
  }, [key]);
  // The last answer stays on screen while the next is fetched; `fresh` says whether it can be saved.
  const fresh = state.key === key;
  return { draft: key ? state.draft : null, error: fresh ? state.error : null, fresh };
}
