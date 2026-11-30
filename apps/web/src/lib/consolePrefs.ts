/**
 * An operator's own settings for the console: theme, table density and
 * whether the sidebar is collapsed.
 *
 * All three live in localStorage and nowhere else. They are conveniences,
 * not state: a browser that cannot store them gets the defaults every time
 * and the console works exactly the same.
 *
 * Read after mount, never during render. localStorage does not exist while
 * the server renders, so a value read in `useState(init)` makes the two
 * renders disagree -- React error 418, which this console has shipped once
 * already.
 */
import { useCallback, useEffect, useState } from 'react';

export type Theme = 'dark' | 'light';
export type Density = 'comfortable' | 'compact';

const THEME_KEY = 'saaradhi_console_theme';
const DENSITY_KEY = 'saaradhi_console_density';
const SIDEBAR_KEY = 'saaradhi_console_sidebar';

function read(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    /* private mode: the preference lasts for this page only */
  }
}

export function readTheme(): Theme {
  // 17 Nov standard: light unless the person chose dark.
  return read(THEME_KEY) === 'dark' ? 'dark' : 'light';
}
export function writeTheme(theme: Theme) {
  write(THEME_KEY, theme);
}

export function readDensity(): Density {
  // Compact unless the operator chose otherwise (owner, 2026-11-03: dense tables by default).
  return read(DENSITY_KEY) === 'comfortable' ? 'comfortable' : 'compact';
}
export function writeDensity(density: Density) {
  write(DENSITY_KEY, density);
}

/** Per operator (22 Nov: "remembered per person"), so a shared machine keeps each choice. */
const sidebarKey = (who?: string | null) => (who ? `${SIDEBAR_KEY}:${who.toLowerCase()}` : SIDEBAR_KEY);
export function readSidebarCollapsed(who?: string | null): boolean {
  return read(sidebarKey(who)) === 'collapsed';
}
export function writeSidebarCollapsed(collapsed: boolean, who?: string | null) {
  write(sidebarKey(who), collapsed ? 'collapsed' : null);
}

/**
 * The theme, as a hook. Light until mounted, which is also the default (the
 * 17 Nov standard), so the first paint and the hydrated one agree for everyone
 * who has not chosen dark.
 */
export function useTheme(): [Theme, (t: Theme) => void] {
  const [theme, setThemeState] = useState<Theme>('light');
  useEffect(() => {
    setThemeState(readTheme());
    // 22 Nov (owner): the choice lives on the operator's ACCOUNT; this browser's copy is only a
    // fast first paint. Light when the account has none.
    let live = true;
    void import('@/lib/api').then(({ api, readToken }) => (readToken() ? api.get<{ theme: Theme }>('/auth/console-preferences/') : Promise.reject(new Error('signed out'))))
      .then((d) => { if (live && (d.theme === 'light' || d.theme === 'dark')) { writeTheme(d.theme); setThemeState(d.theme); } })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  const setTheme = useCallback((t: Theme) => {
    writeTheme(t);
    setThemeState(t);
    void import('@/lib/api').then(({ api, readToken }) => (readToken() ? api.patch('/auth/console-preferences/', { theme: t }) : undefined)).catch(() => undefined);
  }, []);
  return [theme, setTheme];
}

export function useDensity(): [Density, (d: Density) => void] {
  const [density, setDensityState] = useState<Density>('compact');
  useEffect(() => setDensityState(readDensity()), []);
  const setDensity = useCallback((d: Density) => {
    writeDensity(d);
    setDensityState(d);
  }, []);
  return [density, setDensity];
}
