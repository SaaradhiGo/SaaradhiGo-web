/**
 * 29 Nov (review): the public booking page called `/api/staff?to=/pricing/...` while a staff
 * session cookie was in the same browser. `api.get(path)` with no token means "the console's
 * session", and the booking code called it that way. Public, rider and driver pages must never
 * reach the staff proxy: they use `publicApi` (the rider session, or none).
 *
 * This walks the imports from every page outside the console and fails if any module it reaches
 * imports `api` (the console default) or calls the staff proxy itself.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, publicApi } from '@/lib/api';

const SRC = path.resolve(__dirname, '../..');
const ROOTS = ['app/(public)', 'app/(rider)', 'app/(driver)', 'app/t', 'app/layout.tsx', 'app/not-found.tsx'];
/** Console modules a public page reaches only to render the operator's own menu entry. */
const CONSOLE_ONLY = /^(app\/\((console|staff)\)|components\/console)\//;
const IMPORTS_STAFF_API = /import\s*\{[^}]*(?<![\w$])api(?![\w$])[^}]*\}\s*from\s*['"](?:@\/lib\/api|(?:\.\.?\/)+(?:lib\/)?api)['"]/;
const DYNAMIC_STAFF_API = /const\s*\{\s*api\s*\}\s*=\s*await\s+import\(/;
const STAFF_PROXY = /bffFetch\(\s*['"]staff['"]|['"`]\/api\/staff/;

function files(p: string): string[] {
  const full = path.join(SRC, p);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return [p];
  return readdirSync(full).flatMap((f) => files(path.join(p, f)));
}

function resolve(from: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith('@/')) base = spec.slice(2);
  else if (spec.startsWith('.')) base = path.join(path.dirname(from), spec);
  else return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
    const full = path.join(SRC, c);
    if (existsSync(full) && statSync(full).isFile()) return c.replace(/\\/g, '/');
  }
  return null;
}

const SPEC = /(?:import|export)\s[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;

function reached(): string[] {
  const seen = new Set<string>();
  const todo = ROOTS.flatMap(files).map((f) => f.replace(/\\/g, '/')).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f));
  while (todo.length) {
    const f = todo.pop()!;
    if (seen.has(f) || CONSOLE_ONLY.test(f)) continue;
    seen.add(f);
    const text = readFileSync(path.join(SRC, f), 'utf8');
    for (const m of text.matchAll(SPEC)) {
      const r = resolve(f, m[1] ?? m[2]);
      if (r && !seen.has(r)) todo.push(r);
    }
  }
  return [...seen].sort();
}

describe('public, rider and driver pages never use the staff proxy', () => {
  const all = reached();

  it('walks the public pages and the booking code', () => {
    expect(all).toContain('lib/booking.ts');
    expect(all).toContain('lib/markets.ts');
    expect(all).toContain('components/area/rider/RideChoose.tsx');
  });

  it('no module they reach imports the console default `api` or calls /api/staff', () => {
    const bad = all.filter((f) => f !== 'lib/api.ts').filter((f) => {
      const text = readFileSync(path.join(SRC, f), 'utf8');
      return IMPORTS_STAFF_API.test(text) || DYNAMIC_STAFF_API.test(text) || STAFF_PROXY.test(text);
    });
    expect(bad).toEqual([]);
  });
});

describe('on a public page, in a browser that also holds a staff sign-in', () => {
  afterEach(() => {
    document.cookie = 'sg-staff-in=; path=/; max-age=0';
    window.history.replaceState({}, '', '/ops');
  });

  it('the console session is refused before anything is sent', async () => {
    window.history.replaceState({}, '', '/ride/choose?d=abc');
    document.cookie = 'sg-staff-in=1; path=/';
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    await expect(api.get('/pricing/zones/')).rejects.toMatchObject({ code: 'STAFF_SESSION_OFF_CONSOLE' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('publicApi goes to the API as a guest, never to /api/staff', async () => {
    window.history.replaceState({}, '', '/ride/choose?d=abc');
    document.cookie = 'sg-staff-in=1; path=/';
    const fetch = vi.fn(async () => new Response('{"data":{"zones":[]}}', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    await publicApi.get('/pricing/zones/');
    const url = String((fetch.mock.calls[0] as unknown[])[0]);
    expect(url).toMatch(/\/pricing\/zones\/$/);
    expect(url).not.toContain('/api/staff');
  });
});
