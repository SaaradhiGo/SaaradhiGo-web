import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIES, proxy } from './bff';
import { allowedApiBase, apiBaseFor, fallbackBase, resetMarketCache, MARKET_COOKIE } from './markets';

const list = (markets: unknown[]) => new Response(JSON.stringify({ version: 1, markets }), { status: 200 });
beforeEach(() => { resetMarketCache(); process.env.API_INTERNAL_URL = 'https://api.qa.saaradhigo.com/api/v1'; });
afterEach(() => { vi.unstubAllGlobals(); delete process.env.API_INTERNAL_URL; });

describe('the API host for a market', () => {
  it('allows only https saaradhigo.com hosts (never saaradhigo.in)', () => {
    expect(allowedApiBase('https://api.saaradhigo.com/api/v1/')).toBe('https://api.saaradhigo.com/api/v1');
    expect(allowedApiBase('http://api.saaradhigo.com/api/v1/')).toBeNull();
    expect(allowedApiBase('https://api.saaradhigo.com.evil.io/api/v1/')).toBeNull();
    expect(allowedApiBase('https://api.saaradhigo.in/api/v1/')).toBeNull();
    expect(allowedApiBase('https://evil.example/api/v1/')).toBeNull();
    expect(allowedApiBase('https://saaradhigo.com/api/v1/')).toBeNull();
  });

  it('picks IN or US from the listing and rejects a listed host outside the allowlist', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => list([
      { code: 'IN', api_base: 'https://api.saaradhigo.com/api/v1/' },
      { code: 'US', api_base: 'https://evil.example/api/v1/' },
    ])));
    expect(await apiBaseFor('IN')).toBe('https://api.saaradhigo.com/api/v1');
    expect(await apiBaseFor('US')).toBe(fallbackBase('US'));
  });

  it('falls back when the fetch fails or the endpoint 404s', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    expect(await apiBaseFor('US')).toBe(fallbackBase('US'));
    resetMarketCache();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('down'); }));
    expect(await apiBaseFor('IN')).toBe(fallbackBase('IN'));
    expect(fallbackBase('US', false)).toBe('https://api.qa.saaradhigo.com/api/v1');
    expect(fallbackBase('IN', true)).toBe('https://api.saaradhigo.com/api/v1');
    expect(fallbackBase('US', true)).toBe('https://api.us.saaradhigo.com/api/v1');
  });

  it('caches the listing', async () => {
    const f = vi.fn(async () => list([{ code: 'IN', api_base: 'https://api.saaradhigo.com/api/v1/' }]));
    vi.stubGlobal('fetch', f);
    await apiBaseFor('IN'); await apiBaseFor('IN');
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('no market means the configured base, with no lookup', async () => {
    const f = vi.fn(); vi.stubGlobal('fetch', f);
    expect(await apiBaseFor(null)).toBe('https://api.qa.saaradhigo.com/api/v1');
    expect(f).not.toHaveBeenCalled();
  });
});

describe('the market kept with the session', () => {
  const B64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '');
  const jwt = `${B64({ alg: 'x' })}.${B64({ exp: Math.floor(Date.now() / 1000) + 900 })}.s`;
  function call(path: string, headers: Record<string, string>, cookies: Record<string, string> = {}, method = 'POST') {
    const r = new NextRequest(new URL(`/api/rider?to=${path}`, 'https://qa.example'), { method, body: method === 'GET' ? undefined : '{}', headers: { 'x-sg-bff': '1', 'x-sg-path': path, 'content-type': 'application/json', ...headers } });
    for (const [k, v] of Object.entries(cookies)) r.cookies.set(k, v);
    return proxy(r, 'rider');
  }
  const stub = (urls: string[]) => vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    urls.push(String(u));
    if (u.endsWith('/markets/')) return list([{ code: 'US', api_base: 'https://api.us.saaradhigo.com/api/v1/' }]);
    if (u.endsWith('/auth/logout/')) return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ data: { token: jwt, refresh_token: 'r' } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));

  it('a US sign-in calls the US host and keeps the market in a cookie', async () => {
    const urls: string[] = []; stub(urls);
    const res = await call('/auth/login/', { 'x-sg-market': 'US' });
    expect(urls).toContain('https://api.us.saaradhigo.com/api/v1/auth/login/');
    expect(res.cookies.get(MARKET_COOKIE)?.value).toBe('US');
  });

  it('later calls use the cookie, and a header is ignored once signed in', async () => {
    const urls: string[] = []; stub(urls);
    await call('/rider/trips/', { 'x-sg-market': 'IN' }, { [MARKET_COOKIE]: 'US', [COOKIES.rider.at]: jwt }, 'GET');
    expect(urls).toEqual(['https://api.qa.saaradhigo.com/api/v1/markets/', 'https://api.us.saaradhigo.com/api/v1/rider/trips/']);
  });

  it('sign-out clears the market', async () => {
    const urls: string[] = []; stub(urls);
    const res = await call('/auth/logout/', {}, { [MARKET_COOKIE]: 'US', [COOKIES.rider.at]: jwt, [COOKIES.rider.rt]: 'r' });
    expect(res.cookies.get(MARKET_COOKIE)?.value).toBe('');
  });
});
