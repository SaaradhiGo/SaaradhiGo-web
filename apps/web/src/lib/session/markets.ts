/**
 * Which API host serves a market (Phase 3, two-country deployments). The backend lists them at
 * `<api>/markets/`; this server asks, keeps the answer ~5 min, and trusts only https hosts under
 * saaradhigo.com / saaradhigo.in. Any failure (or a 404 before the endpoint ships) uses a built-in list.
 */
import { IS_PRODUCTION } from '@/lib/consoleEnv';

export type MarketCode = 'IN' | 'US';
export const MARKET_COOKIE = 'sg_api_market';
export const MARKET_HEADER = 'x-sg-market';

const TTL_MS = 5 * 60 * 1000;
const configured = () => (process.env.API_INTERNAL_URL || process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v1').replace(/\/$/, '');

export function parseMarket(v: string | null | undefined): MarketCode | null {
  const c = (v ?? '').trim().toUpperCase();
  return c === 'IN' || c === 'US' ? c : null;
}

/** An api_base is accepted only as https on a saaradhigo.com / .in host. */
export function allowedApiBase(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  try {
    const u = new URL(raw);
    const h = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    if (!(h.endsWith('.saaradhigo.com') || h.endsWith('.saaradhigo.in'))) return null;
    return `${u.origin}${u.pathname}`.replace(/\/$/, '');
  } catch {
    return null;
  }
}

export function fallbackBase(market: MarketCode, production = IS_PRODUCTION): string {
  if (!production) return configured();
  return market === 'US' ? 'https://api.saaradhigo.com/api/v1' : 'https://api.saaradhigo.in/api/v1';
}

let cache: { at: number; bases: Partial<Record<MarketCode, string>> } | null = null;

export function resetMarketCache() { cache = null; }

async function listed(): Promise<Partial<Record<MarketCode, string>>> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.bases;
  let bases: Partial<Record<MarketCode, string>> = {};
  try {
    const r = await fetch(`${configured()}/markets/`, { headers: { Accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(3000) });
    if (r.ok) {
      const json = await r.json();
      for (const m of Array.isArray(json?.markets) ? json.markets : []) {
        const code = parseMarket(m?.code);
        const base = allowedApiBase(m?.api_base);
        if (code && base) bases[code] = base;
      }
    }
  } catch {
    bases = {};
  }
  cache = { at: Date.now(), bases };
  return bases;
}

/** The API base for a market: the listed one when allowed, else the built-in. No market: the configured base. */
export async function apiBaseFor(market: MarketCode | null): Promise<string> {
  if (!market) return configured();
  return (await listed())[market] ?? fallbackBase(market);
}
