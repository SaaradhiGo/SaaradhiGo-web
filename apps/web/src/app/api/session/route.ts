import { NextResponse, type NextRequest } from 'next/server';
import {
  ROLES,
  type Role,
  SESSION_COOKIE,
  SESSION_MAX_AGE,
  type Session,
  sessionSecret,
  signSession,
  verifySession,
} from '@/lib/session/cookie';
import { AREA_COOKIE } from '@/lib/session/routing';
import { COOKIES, clearSession } from '@/lib/session/bff';
import { MARKET_COOKIE, apiBaseFor, parseMarket } from '@/lib/session/markets';

/**
 * Turns the rider/driver session into the signed role cookie the middleware
 * reads. POST after sign-in (14 Nov: the token is read from the HttpOnly
 * session cookie, never sent by the page; a `token` in the body is still
 * accepted for tests and old tabs); PATCH { role } to switch
 * area on an account that holds both; DELETE on sign-out.
 *
 * The role is never taken from the request: the backend is asked who the
 * token belongs to, and only its answer is signed.
 */
type Profile = { id?: number | string; role?: string | null; roles?: string[] | null; country?: string | null };

/** 13 Nov: the account's market, which the footer and legal pages fall back to (lib/legal.ts). */
const ACCOUNT_MARKET_COOKIE = 'sg-account-market';

function rolesOf(p: Profile): Role[] {
  const all = [...(p.roles ?? []), p.role ?? ''];
  return ROLES.filter((r) => all.includes(r));
}

function cookieFor(res: NextResponse, value: string, maxAge = SESSION_MAX_AGE, area?: Role) {
  res.cookies.set(SESSION_COOKIE, value, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  });
  // 12 Nov: which sign-in to send this browser to once the session has ended (routing.ts AREA_COOKIE).
  if (area) {
    res.cookies.set(AREA_COOKIE, area, {
      sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 365 * 24 * 60 * 60,
    });
  }
  return res;
}

export async function POST(req: NextRequest) {
  const secret = sessionSecret();
  if (!secret) return NextResponse.json({ error: 'SESSION_UNCONFIGURED' }, { status: 503 });
  const { token: sent, role: wanted } = (await req.json().catch(() => ({}))) as { token?: string; role?: string };
  const token = sent || req.cookies.get(COOKIES.rider.at)?.value;
  if (!token) return NextResponse.json({ error: 'NO_TOKEN' }, { status: 400 });

  const api = await apiBaseFor(parseMarket(req.cookies.get(MARKET_COOKIE)?.value));
  const res = await fetch(`${api}/auth/profile/`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    cache: 'no-store',
  }).catch(() => null);
  if (!res || !res.ok) return NextResponse.json({ error: 'TOKEN_REFUSED' }, { status: 401 });
  // success_response wraps it: { data: { user } } or { data }.
  const body = (await res.json()) as Profile & { data?: Profile & { user?: Profile } };
  const profile = body.data?.user ?? body.data ?? body;
  const roles = rolesOf(profile);
  if (!roles.length || profile.id == null) return NextResponse.json({ error: 'NOT_RIDER_OR_DRIVER' }, { status: 403 });

  // No role asked for (a browser handing its token over again): keep the area this browser is
  // using -- its live session, else the last area it signed in to -- rather than the first role.
  const current = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, secret);
  const hint = req.cookies.get(AREA_COOKIE)?.value;
  const kept = [current?.uid === String(profile.id) ? current?.role : undefined, hint].find((r) => roles.includes(r as Role)) as Role | undefined;
  const role = roles.includes(wanted as Role) ? (wanted as Role) : (kept ?? roles[0]);
  const session: Session = { uid: String(profile.id), roles, role, exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE };
  const out = cookieFor(NextResponse.json({ role, roles }), await signSession(session, secret), SESSION_MAX_AGE, role);
  const country = String(profile.country ?? '').toUpperCase();
  if (country === 'IN' || country === 'US') {
    out.cookies.set(ACCOUNT_MARKET_COOKIE, country, {
      sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_MAX_AGE,
    });
  }
  return out;
}

/** Switch area; only to a role the signed cookie already lists. */
export async function PATCH(req: NextRequest) {
  const secret = sessionSecret();
  const current = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, secret);
  if (!current || !secret) return NextResponse.json({ error: 'NO_SESSION' }, { status: 401 });
  const { role } = (await req.json().catch(() => ({}))) as { role?: string };
  if (!current.roles.includes(role as Role)) return NextResponse.json({ error: 'ROLE_NOT_HELD' }, { status: 403 });
  const next: Session = { ...current, role: role as Role };
  return cookieFor(NextResponse.json({ role: next.role, roles: next.roles }), await signSession(next, secret), SESSION_MAX_AGE, next.role);
}

/** The active role and the roles held, for the "Switch to …" control. */
export async function GET(req: NextRequest) {
  const s = await verifySession(req.cookies.get(SESSION_COOKIE)?.value, sessionSecret());
  if (!s) return NextResponse.json({ error: 'NO_SESSION' }, { status: 401 });
  return NextResponse.json({ role: s.role, roles: s.roles });
}

export async function DELETE() {
  const res = cookieFor(NextResponse.json({ ok: true }), '', 0);
  clearSession(res, 'rider');
  return res;
}
