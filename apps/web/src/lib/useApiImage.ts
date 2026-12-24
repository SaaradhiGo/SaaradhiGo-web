'use client';

import { useEffect, useState } from 'react';
import { apiDownload, type Who } from './api';

/**
 * Profile and handover photos come through the signed-in API, never a storage link (24 Dec, owner).
 * The backend hands out `/api/v1/auth/users/7/avatar/?v=…` (or the same path on its own host); an
 * <img> cannot send the session, so the page fetches the bytes and shows a blob: URL.
 */

/** The session path for a backend file URL (`/auth/users/7/avatar/?v=x`), or null if it is not one. */
export function apiPathOf(src: string | null | undefined): string | null {
  if (!src) return null;
  let path = src;
  if (/^https?:\/\//i.test(src)) {
    try {
      const u = new URL(src);
      path = u.pathname + u.search;
    } catch {
      return null;
    }
  }
  const m = /^\/api\/v1(\/.*)$/.exec(path);
  return m ? m[1] : null;
}

/** A blob: URL for the photo at `src`, or null while it loads, when there is none, or when it fails. Revoked on change and unmount. */
export function useApiImage(src: string | null | undefined, who: Who): string | null {
  const path = apiPathOf(src);
  const [shown, setShown] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path) return undefined;
    let live = true;
    let url: string | null = null;
    apiDownload(path, who).then(({ blob }) => {
      if (!live) return;
      url = URL.createObjectURL(blob);
      setShown({ path, url });
    }, () => { if (live) setShown(null); });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path, who]);
  return shown && shown.path === path ? shown.url : null;
}
