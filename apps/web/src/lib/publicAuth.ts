// Rider and driver authentication for the public site.
//
// WHAT THE BACKEND ACTUALLY OFFERS, which is what these functions mirror:
//
//   POST /auth/otp/verify/            SMS code -> phone proof (no account, no session)
//   POST /auth/email/register/        create a rider or driver account (needs the proof)
//   POST /auth/email/login/           email + password -> tokens
//   POST /auth/password/forgot/       request a reset link
//   POST /auth/password/reset/        uid + token + new password
//   POST /auth/email/verify/confirm/  uid + token -> address verified
//   POST /auth/otp/ + /auth/login/    the phone route, unchanged
//
// TWO THINGS THAT SHAPE THE UI
//
// 1. An account cannot sign in with a password until its address is
//    verified. The server answers AUTH_EMAIL_UNVERIFIED, and the sign-in
//    page turns that into a specific instruction rather than "login failed".
//
// 2. Registration answers the same way whether the account was created or
//    the address was already taken. That is deliberate on the server side --
//    it stops the form being used to discover who holds an account -- so the
//    UI must not claim "account created!" either. It says to check the inbox.
//
// SEPARATE SESSIONS FROM THE OPS CONSOLE
// A rider's session has its own cookies, never the console's, so a rider session can never be
// read as an operator's. 14 Nov (owner): the tokens are in Secure, HttpOnly cookies held by this
// site's server (lib/session/bff.ts); page script never sees them and nothing is written to
// localStorage or sessionStorage but the account's display copy (name, role).

import { ApiError, RIDER_SESSION, accountMemory, publicApi, forgetRideDrafts, signOutRider, signedIn } from './api';

export const RIDER_TOKEN_KEY = 'saaradhi_rider_access_token';
export const RIDER_REFRESH_KEY = 'saaradhi_rider_refresh_token';
/** Where the account was stored before 14 Nov; now only ever deleted (lib/api.ts). */
export const RIDER_USER_KEY = 'saaradhi_rider_user';

export type PublicRole = 'rider' | 'driver';

/**
 * WHO is signed in, not merely THAT someone is.
 *
 * The session used to be a token and nothing else. Every screen that asked
 * "are we signed in?" got a yes or a no and had no way to ask anything
 * further, so the site had exactly one signed-in appearance -- the rider's.
 * A driver who signed in correctly was shown "My trips" in the header and
 * the rider homepage underneath it, with no driver screen anywhere and no
 * name, number or role on display. The sign-in had worked; the product
 * simply never looked at its own answer.
 *
 * The login response already carries the account. It is kept here, beside
 * the token it came with, so the role is available the moment the page
 * renders rather than after a round trip -- and refreshed from
 * `/auth/profile/` so a stale copy cannot outlive a change.
 */
export type SessionUser = {
  id?: number | string;
  /** 11 Nov: riders sign up by email; the number is proved at the first booking. */
  phone_verified?: boolean;
  email_verified?: boolean;
  full_name?: string | null;
  email?: string | null;
  phone_number?: string | null;
  role?: string | null;
  avatar?: string | null;
  city?: string | null;
  created_at?: string | null;
};

/** The signed-in account for this page, in memory only (never browser storage, 14 Nov). */
export function readSessionUser(): SessionUser | null {
  return (accountMemory.rider as SessionUser | null) ?? null;
}

function writeSessionUser(user: SessionUser | null) {
  accountMemory.rider = user;
}

/** The account as the server currently has it. Also refreshes the copy. */
export async function fetchProfile(): Promise<SessionUser | null> {
  const token = readRiderToken();
  if (!token) return null;
  const user = await publicApi.get<SessionUser>('/auth/profile/', token);
  writeSessionUser(user);
  announceSession();
  return user;
}

/** Update the name or email on the signed-in account. */
export async function updateProfile(patch: {
  full_name?: string;
  email?: string;
}): Promise<SessionUser> {
  const token = readRiderToken();
  const user = await publicApi.patch<SessionUser>('/auth/update/', patch, token);
  writeSessionUser(user);
  announceSession();
  return user;
}

export type RegisterInput = {
  fullName: string;
  phone: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: PublicRole;
  /** From `verifyPhoneForSignup`: proves the number (AUDIT 27.78, H4). */
  phoneProof: string;
};

/** Sending an SMS costs money and reaches a real handset, so it is opt-in. */
export function otpSendingEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ALLOW_OTP_SEND === 'true';
}

export function looksLikePhone(value: string): boolean {
  return /^\+\d{8,15}$/.test(value.replace(/[\s-]/g, ''));
}

export function normalisePhone(value: string): string {
  return value.replace(/[\s-]/g, '');
}

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * The rider/driver session to send a call with (RIDER_SESSION), or null when signed out. It is
 * not a token: the token stays in an HttpOnly cookie and the server adds it (14 Nov).
 */
export function readRiderToken(): string | null {
  return signedIn('rider') ? RIDER_SESSION : null;
}

/**
 * Fired in THIS tab when the rider signs in or out.
 *
 * The browser's own `storage` event only reaches OTHER tabs, so a component
 * that renders the session -- the nav -- had no way to learn about a sign-in
 * that happened beside it. The result was a rider who had just signed in
 * still being offered "Log in" and "Sign up" in the header, on the very page
 * their sign-in had returned them to.
 */
export const SESSION_EVENT = 'saaradhi:session';

function announceSession() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(SESSION_EVENT));
}

/** A sign-in has happened (its tokens are already cookies): keep the account's display copy. */
export function writeRiderTokens(user?: SessionUser | null) {
  if (user !== undefined) writeSessionUser(user);
  announceSession();
}

export function clearRiderTokens() {
  // The server's copy of the role goes too, or the middleware would keep
  // routing this browser into an area it can no longer load data for; and the
  // refresh token is revoked and the session cookies cleared.
  if (typeof fetch === 'function' && typeof window !== 'undefined') {
    void signOutRider().finally(() => {
      fetch('/api/session', { method: 'DELETE', keepalive: true }).catch(() => {});
    });
    try {
      document.cookie = 'sg-rider-in=; path=/; max-age=0';
    } catch {
      /* no cookie access */
    }
  }
  try {
    window.localStorage.removeItem(RIDER_TOKEN_KEY);
    window.localStorage.removeItem(RIDER_REFRESH_KEY);
    window.localStorage.removeItem(RIDER_USER_KEY);
    accountMemory.rider = null;
    forgetRideDrafts();
  } catch {
    /* nothing to clear */
  }
  announceSession();
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

/**
 * Create an account. Resolves with the server's message on success.
 *
 * The caller must NOT say "account created": see the note at the top.
 */
export async function registerAccount(input: RegisterInput) {
  // `verification_required` is a property of the DEPLOYMENT, not of this
  // address -- it is the same for every caller, so it reveals nothing about
  // whether a particular address was already registered. It is false where
  // the server cannot send mail, in which case the account is ready to use
  // and telling someone to check an inbox would be a lie.
  return publicApi.post<{ message?: string; verification_required?: boolean }>(
    '/auth/email/register/', {
    full_name: input.fullName.trim(),
    phone_number: normalisePhone(input.phone),
    email: input.email.trim(),
    password: input.password,
    confirm_password: input.confirmPassword,
    role: input.role,
    phone_proof: input.phoneProof,
    },
    null,
  );
}

/**
 * Prove the number with its SMS code BEFORE the account is created
 * (AUDIT 27.78, H4).
 *
 * Email sign-up used to take the number on trust, so anyone could register a
 * stranger's number and the stranger could then never sign up. The code comes
 * from `sendPublicOtp` (same endpoint, same QA test-phone codes); this checks
 * it WITHOUT signing in or creating anything and returns a short-lived,
 * single-use proof that `registerAccount` must carry.
 */
export async function verifyPhoneForSignup(phone: string, otp: string) {
  return publicApi.post<{ phone_proof: string; expires_in?: number }>('/auth/otp/verify/', {
    phone_number: normalisePhone(phone),
    otp: otp.trim(),
  }, null);
}

// ---------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------

/** `session: true`: the server kept the tokens as cookies and took them out of the answer. */
type LoginResp = { session?: boolean; user?: SessionUser };

function storeSession(data: LoginResp) {
  if (!data?.session) {
    throw new ApiError(
      200,
      'AUTH_NO_TOKEN',
      'Signed in, but the server returned no token. Please try again.',
    );
  }
  // The account travels WITH the token. Every signed-in screen then knows
  // whose session this is without a second request -- which is what lets the
  // header greet a driver as a driver instead of showing them a rider's nav.
  writeRiderTokens(data.user ?? null);
  return data;
}

/**
 * Give the server the signed role cookie it routes by (owner, 2026-11-08).
 * Resolves with the area to open; null where the server could not set it.
 */
export async function establishServerSession(_session?: string | null, role?: PublicRole) {
  // The server reads the token from its own cookie; none is sent from here (14 Nov).
  const res = await fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
    credentials: 'same-origin',
  }).catch(() => null);
  if (!res?.ok) return null;
  return (await res.json()) as { role: PublicRole; roles: PublicRole[] };
}

/** Switch area on an account that is both a rider and a driver. */
export async function switchRole(role: PublicRole) {
  const res = await fetch('/api/session', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

/** The roles the signed-in account holds, from the server's cookie. */
export async function sessionRoles(): Promise<{ role: PublicRole; roles: PublicRole[] } | null> {
  const res = await fetch('/api/session', { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}

/**
 * Refuse an operator account at the rider and driver entrances.
 *
 * Riders and drivers are no longer turned away at each other's door: either
 * sign-in opens the account's own area (owner, 2026-11-08).
 *
 * A driver signing in through the rider entrance used to be accepted and
 * landed on the rider home, where every driver action is missing; a rider
 * through the driver entrance got an empty driver app. The server is still
 * the authority -- it refuses the actions either way -- but letting the
 * wrong role in and then showing them a broken screen is not an answer.
 *
 * The session is cleared before throwing, so a refused sign-in leaves no
 * token behind.
 */
function requireRole(data: LoginResp, expected: PublicRole) {
  const actual = data?.user?.role;
  if (actual && actual !== 'rider' && actual !== 'driver' && actual !== expected) {
    clearRiderTokens();
    // Name the door they should have used, rather than the role they are.
    // "That is a staff account" told an operator what they already knew and
    // nothing about where to go.
    const elsewhere =
      actual === 'driver'
        ? 'This is a driver account — use the driver sign-in.'
        : actual === 'rider'
          ? 'This is a rider account — use the rider sign-in.'
          : 'This is an operator account — sign in to the operations console.';
    throw new ApiError(403, 'AUTH_WRONG_ROLE', elsewhere, true);
  }
  return data;
}

export async function signInWithEmail(
  email: string,
  password: string,
  expectedRole?: PublicRole,
) {
  const data = await publicApi.post<LoginResp>('/auth/email/login/', {
    email: email.trim(),
    password,
  }, RIDER_SESSION);
  const session = storeSession(data);
  if (expectedRole) requireRole(session, expectedRole);
  const area = await establishServerSession(null, expectedRole);
  return { ...session, area: area?.role ?? null };
}

/**
 * A rider's account from a name, an email and a password (11 Nov, Srini's ruling). The server
 * signs the new rider in at once; the confirmation link it sends does not block anything.
 */
export async function registerRider(input: { fullName: string; email: string; password: string }) {
  const data = await publicApi.post<LoginResp>('/auth/email/register/', {
    full_name: input.fullName.trim(),
    email: input.email.trim(),
    password: input.password,
    role: 'rider',
  }, RIDER_SESSION);
  const session = storeSession(data);
  await establishServerSession(null, 'rider');
  return session;
}

/**
 * Numbers for which the mobile route works on an environment that does not
 * send SMS to the public.
 *
 * These are the SAME numbers the server already carries in
 * `TEST_PHONE_NUMBERS`, which it answers without ever calling SNS. Listing
 * them here does not create a bypass and does not weaken anything: it only
 * stops the UI from offering a journey that would fail, and lets the mobile
 * route be exercised in QA without sending a message to a real handset.
 */
export function qaTestPhones(): string[] {
  return (process.env.NEXT_PUBLIC_QA_TEST_PHONES || '')
    .split(',')
    .map((v) => normalisePhone(v))
    .filter(Boolean);
}

export function phoneAllowedForOtp(phone: string): boolean {
  if (otpSendingEnabled()) return true;
  return qaTestPhones().includes(normalisePhone(phone));
}

export async function sendPublicOtp(phone: string, role: PublicRole) {
  if (!phoneAllowedForOtp(phone)) {
    throw new ApiError(
      0,
      'OTP_SENDING_DISABLED',
      'This environment does not send text messages to the public. Sign in '
        + 'with your email and password, or use an approved QA test number.',
    );
  }
  return publicApi.post<{ message?: string }>('/auth/otp/', {
    phone_number: normalisePhone(phone),
    role,
  }, null);
}

export async function verifyPublicOtp(
  phone: string,
  otp: string,
  expectedRole?: PublicRole,
) {
  const data = await publicApi.post<LoginResp>('/auth/login/', {
    phone_number: normalisePhone(phone),
    otp: otp.trim(),
  }, RIDER_SESSION);
  const session = storeSession(data);
  if (expectedRole) requireRole(session, expectedRole);
  const area = await establishServerSession(null, expectedRole);
  return { ...session, area: area?.role ?? null };
}

// ---------------------------------------------------------------------------
// Password reset and email verification
// ---------------------------------------------------------------------------

export async function requestPasswordReset(email: string) {
  return publicApi.post<{ message?: string }>('/auth/password/forgot/', {
    email: email.trim(),
  }, null);
}

export async function resetPassword(
  uid: string,
  token: string,
  newPassword: string,
) {
  return publicApi.post<{ message?: string }>('/auth/password/reset/', {
    uid,
    token,
    new_password: newPassword,
  }, null);
}

export async function confirmEmailVerification(uid: string, token: string) {
  return publicApi.post<{ message?: string }>('/auth/email/verify/confirm/', {
    uid,
    token,
  }, null);
}

/** Turn a server error into something the person can act on. */
export function messageFor(err: unknown, fallback: string): string {
  // Only text the SERVER wrote for a person reaches a screen. Anything this
  // client synthesised from a status code -- "HTTP 502" -- is for the log,
  // and the caller's fallback is what the rider reads instead.
  if (err instanceof ApiError && err.fromServer && err.message) return err.message;
  return fallback;
}

/** The address exists but has not been confirmed yet. */
export function isUnverified(err: unknown): boolean {
  return err instanceof ApiError && err.code === 'AUTH_EMAIL_UNVERIFIED';
}
