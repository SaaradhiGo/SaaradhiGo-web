// Thin REST client for the backend API.
//
// 14 Nov (owner): login keys are kept in Secure, HttpOnly cookies, never in browser storage.
// A signed-in call goes to this site (`/api/staff` for the console, `/api/rider` for riders and
// drivers) with the backend path after `?to=`; the server adds the token, renews it, and hands
// the answer back (lib/session/bff.ts). A public call (no session) still goes straight to the API.

const BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:8000/api/v1';

/** Fired on `window` after every successful console GET (the shell's freshness line). */
export const CONSOLE_DATA_LOADED = 'sg:console-data-loaded';

/** Where sessions were kept before 14 Nov; read once to hand them to the server, then deleted. */
export const TOKEN_KEY = 'saaradhi_admin_access_token';
export const REFRESH_KEY = 'saaradhi_admin_refresh_token';
const LEGACY = {
  staff: [TOKEN_KEY, REFRESH_KEY],
  rider: ['saaradhi_rider_access_token', 'saaradhi_rider_refresh_token'],
} as const;

/**
 * 14 Nov (owner): no personal data in browser storage. The signed-in account (name, phone, id) is
 * held in memory for this page only and read again from the session (`/auth/profile/`,
 * `/admin-access/me/`); copies older versions saved in localStorage are deleted on the next visit.
 */
export const OLD_PERSONAL_KEYS = ['saaradhi_rider_user', 'saaradhi_admin_user'];
export const accountMemory: { rider: unknown | null; staff: unknown | null } = { rider: null, staff: null };

function forgetStoredPersonalData() {
  try {
    for (const k of OLD_PERSONAL_KEYS) window.localStorage.removeItem(k);
  } catch {
    /* no storage */
  }
}
if (typeof window !== 'undefined') forgetStoredPersonalData();

/**
 * 15 Nov (owner): signing out also forgets the trips being planned in this tab (`sg-ride-draft:*`
 * in sessionStorage: the saved pickup and drop addresses). Not on every visit: a guest's draft has
 * to survive signing in at Book.
 */
export const RIDE_DRAFT_PREFIX = 'sg-ride-draft:';
export function forgetRideDrafts() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(RIDE_DRAFT_PREFIX)) keys.push(k);
    }
    for (const k of keys) window.sessionStorage.removeItem(k);
  } catch {
    /* no storage */
  }
}

/** Pass as the token argument to send a call as the rider/driver session (the cookie on the server). */
export const RIDER_SESSION = 'sg:rider-session';

export type Who = 'staff' | 'rider';
const MARKER: Record<Who, string> = { staff: 'sg-staff-in', rider: 'sg-rider-in' };

function hasCookie(name: string): boolean {
  if (typeof document === 'undefined') return false;
  try {
    return document.cookie.split(';').some((c) => c.trim().startsWith(`${name}=1`));
  } catch {
    return false;
  }
}

function legacyTokens(who: Who): { access: string | null; refresh: string | null } {
  try {
    const [a, r] = LEGACY[who];
    return { access: window.localStorage.getItem(a), refresh: window.localStorage.getItem(r) };
  } catch {
    return { access: null, refresh: null };
  }
}

const adopting: Partial<Record<Who, Promise<boolean>>> = {};

/**
 * A session saved in localStorage before 14 Nov: handed to the server once, which turns it into
 * cookies, and deleted from storage whatever the answer. Refused, the session ends cleanly.
 */
export function adoptLegacySession(who: Who): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (adopting[who]) return adopting[who]!;
  const { access, refresh } = legacyTokens(who);
  if (!access && !refresh) return Promise.resolve(false);
  try {
    for (const k of LEGACY[who]) window.localStorage.removeItem(k);
  } catch {
    /* nothing to remove */
  }
  adopting[who] = fetch(`/api/${who}/adopt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-sg-bff': '1' },
    body: JSON.stringify({ access, refresh }),
    credentials: 'same-origin',
  }).then((r) => {
    if (!r.ok) sessionEnded(who);
    return r.ok;
  }).catch(() => false).finally(() => { delete adopting[who]; });
  return adopting[who]!;
}

/** Whether a session exists for `who`: the server's readable marker, or one still to be handed over. */
export function signedIn(who: Who): boolean {
  if (typeof window === 'undefined') return false;
  if (hasCookie(MARKER[who])) return true;
  const legacy = legacyTokens(who);
  if (legacy.access || legacy.refresh) {
    void adoptLegacySession(who);
    return true;
  }
  return Boolean(adopting[who]);
}

/** A truthy value while the console is signed in (no token is readable any more). */
export function readToken(): string | null {
  return signedIn('staff') ? 'staff-session' : null;
}

/** This browser now signs in to the console: an ended session on /trips goes to /login (12 Nov). */
export function writeTokens(_ignored?: unknown) {
  try {
    document.cookie = 'sg-area=console; path=/; max-age=31536000; samesite=lax';
  } catch {
    /* no cookie access: routing falls back to the console, as before */
  }
}

/** The session has ended (refused and not renewable): forget everything this browser shows of it. */
function sessionEnded(who: Who) {
  if (typeof window === 'undefined') return;
  try {
    document.cookie = `${MARKER[who]}=; path=/; max-age=0`;
    for (const k of LEGACY[who]) window.localStorage.removeItem(k);
  } catch {
    /* nothing to clear */
  }
  accountMemory[who] = null;
  forgetStoredPersonalData();
  if (who === 'rider') forgetRideDrafts();
  window.dispatchEvent(new Event(who === 'staff' ? CONSOLE_SESSION_ENDED : 'saaradhi:session'));
}

export function clearTokens() {
  if (typeof window === 'undefined') return;
  try {
    for (const k of LEGACY.staff) window.localStorage.removeItem(k);
    forgetStoredPersonalData();
    document.cookie = `${MARKER.staff}=; path=/; max-age=0`;
  } catch {
    /* nothing to clear */
  }
}

/**
 * Sign the console out: the server revokes the refresh token held in its cookie (AUDIT 27.78, M4)
 * and clears the cookies; then this browser forgets the operator. Bounded: never hangs.
 */
export async function signOutConsole(): Promise<void> {
  if (typeof window === 'undefined') return;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
  try {
    await bffFetch('staff', 'POST', '/auth/logout/', { body: '{}', type: 'application/json', signal: controller?.signal });
  } catch {
    /* offline or refused: the session still goes from this browser */
  } finally {
    if (timer) clearTimeout(timer);
  }
  clearTokens();
  accountMemory.staff = null;
}

/** Sign a rider or driver out on the server: refresh token revoked, cookies cleared. */
export async function signOutRider(): Promise<void> {
  try {
    await bffFetch('rider', 'POST', '/auth/logout/', { body: '{}', type: 'application/json' });
  } catch {
    /* offline: /api/session DELETE clears the cookies as well */
  }
}

/** The country picked on the sign-in form; the server then calls that market's API host (Phase 3). */
let signInMarket: 'IN' | 'US' | null = null;
export function setSignInMarket(code: string | null | undefined) {
  const c = (code ?? '').toUpperCase();
  signInMarket = c === 'IN' || c === 'US' ? c : null;
}
export const signInMarketPicked = () => signInMarket;

/** One call through this site's server as `who`; tells the page when the session has ended. */
export async function bffFetch(
  who: Who,
  method: string,
  path: string,
  { body, type, signal }: { body?: BodyInit; type?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  // 29 Nov (review): the staff session is the console's alone. A public or rider page that asks for
  // it is a bug; refuse here, before the browser sends the staff cookie anywhere.
  if (who === 'staff' && typeof window !== 'undefined' && !onConsolePage(window.location.pathname)) {
    throw new ApiError(403, 'STAFF_SESSION_OFF_CONSOLE', 'This page cannot use the console session.', false);
  }
  await adoptLegacySession(who);
  // The path goes exactly in `x-sg-path`, which the server reads; the `?to=` copy is for logs only
  // (Next re-encodes a route's query string, so the server never reads it).
  const resp = await fetch(`/api/${who}?to=${path}`, {
    method,
    headers: {
      'x-sg-bff': '1',
      'x-sg-path': path,
      // Maps cost (9 Nov): the backend counts each Google call against the surface that asked.
      'x-sg-surface': 'rider_web',
      ...(who === 'rider' && signInMarket ? { 'x-sg-market': signInMarket } : {}),
      ...(type ? { 'Content-Type': type } : {}),
    },
    body,
    credentials: 'same-origin',
    signal,
  });
  if (resp.headers?.get?.('x-sg-session') === 'ended') sessionEnded(who);
  return resp;
}

export class ApiError extends Error {
  /**
   * Whether `message` was written by the server FOR A PERSON.
   *
   * It matters because `messageFor` decides from it whether the text may be
   * shown to a rider. A 502 from a gateway has no error body, so the message
   * became "HTTP 502" -- which is true, useless to a passenger, and was
   * appearing on the booking panel. The status is still on the error for the
   * log; it is simply no longer mistaken for copy.
   */
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fromServer: boolean = false,
    /**
     * Which input the server blamed, when it named one.
     *
     * Without this a field error could only be shown as a banner at the top
     * of the form. "Enter a valid email address." then appeared on whatever
     * step the person happened to be on -- on the driver sign-up it landed
     * on the contact-number step, pointing at a field that was fine, while
     * the email box it was about was on a screen they had already left.
     */
    public field: string | null = null,
    /**
     * Extra data the server sent with the error. Today only the sign-in's
     * `setup` (20 Nov): the QR code for a new operator's authenticator,
     * sent with AUTH_MFA_REQUIRED after the password was proved.
     */
    public detail: { setup?: MfaSetup; canSignInWithPhone?: boolean } | null = null,
  ) {
    super(message);
  }
}

/** A new operator's authenticator, shown once at the first sign-in. */
export type MfaSetup = {
  method: 'totp';
  secret: string;
  otpauth_uri: string;
  qr_svg: string;
  account: string;
  issuer: string;
};

/**
 * `authToken` exists because this client serves TWO principals.
 *
 * The ops console stores its session under `saaradhi_admin_access_token`;
 * a rider on the public site stores one under `saaradhi_rider_access_token`.
 * `readToken()` only ever knew about the first, so every authenticated call
 * the public site made went out with NO Authorization header and came back
 * 401 -- which looked like a broken endpoint rather than a missing token.
 *
 * Callers on the public side pass their own token explicitly. Nothing here
 * guesses which principal is active, because guessing is how a rider session
 * would end up being sent to an operator endpoint.
 */
/** The extra facts an error envelope may carry: the MFA setup, or (round 22) that the number on
 *  another account may be signed in with instead. Both fetch paths use it. */
export function errorDetail(err: any): ApiError['detail'] {
  const detail: NonNullable<ApiError['detail']> = {};
  if (err?.setup && typeof err.setup === 'object') detail.setup = err.setup as MfaSetup;
  if (typeof err?.can_sign_in_with_phone === 'boolean') detail.canSignInWithPhone = err.can_sign_in_with_phone;
  return Object.keys(detail).length ? detail : null;
}

async function call<T>(
  method: string,
  path: string,
  body?: unknown,
  authToken?: string | null,
): Promise<T> {
  // undefined: the console's session. RIDER_SESSION: the rider/driver session. null: no session.
  const who: Who | null = authToken === undefined ? 'staff' : authToken === RIDER_SESSION ? 'rider' : null;
  const payload = body ? JSON.stringify(body) : undefined;
  const resp = who
    ? await bffFetch(who, method, path, { body: payload, type: 'application/json' })
    : await fetch(`${BASE}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'X-SG-Surface': 'rider_web',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: payload,
    });
  let json: any = null;
  try {
    json = await resp.json();
  } catch {
    /* empty response is fine */
  }
  if (!resp.ok) {
    const err = json?.error ?? {};
    const authored = typeof err.message === 'string' && err.message.trim() !== '';
    noteSessionEnd(resp.status, who);
    throw new ApiError(
      resp.status,
      err.code ?? 'UNKNOWN_ERROR',
      authored ? err.message : `HTTP ${resp.status}`,
      authored,
      typeof err.field === 'string' && err.field !== 'general' ? err.field : null,
      errorDetail(err),
    );
  }
  // Standard backend envelope: {status, data} for success
  // or DRF pagination response (results / next / previous).
  // The console's "Updated N s ago": the last time any console read came back.
  if (method === 'GET' && who === 'staff' && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CONSOLE_DATA_LOADED, { detail: Date.now() }));
  }
  return (json?.data ?? json) as T;
}

/**
 * Fired on `window` when a console request is refused for the token it
 * carried. The shell listens and sends the operator back to sign in with a
 * message that says the session ENDED -- which is what happened -- rather
 * than dumping them on a blank sign-in form mid-task with no explanation.
 */
export const CONSOLE_SESSION_ENDED = 'saaradhi:console-session-ended';

function noteSessionEnd(status: number, who: Who | null) {
  // Only the console's own session, and only once the server could not renew it (it renews and
  // retries before answering 401, and then clears the marker). The rider areas end their own.
  if (status !== 401 || who !== 'staff' || typeof window === 'undefined') return;
  if (hasCookie(MARKER.staff)) return;
  clearTokens();
  window.dispatchEvent(new Event(CONSOLE_SESSION_ENDED));
}

/**
 * Send a file (and fields) as multipart, through OUR API.
 *
 * WHY NOT THE PRESIGNED DIRECT-TO-S3 PUT, which exists and is the better
 * shape on paper: a browser will not make that PUT unless the BUCKET
 * publishes a CORS rule allowing the origin, and the Railway-managed bucket
 * does not. Its storage API also refuses `PutBucketCORS` with the
 * credentials the deployment holds, so the rule cannot be added from the
 * application side at all. Measured, not assumed: the PUT fails in the
 * browser with `net::ERR_FAILED` before it leaves.
 *
 * The Android apps never hit this because a native HTTP client does not
 * enforce CORS, which is why the presign path has always looked fine.
 *
 * So the web sends the bytes to Django, which writes them to S3 with server
 * credentials. That costs a worker for the length of the upload, which for
 * a driver's documents -- a few megabytes, a handful of times, once -- is a
 * trade worth making to remove a dependency on a bucket setting nobody can
 * verify. It is also STRICTER: the server validates the real bytes with
 * `validate_document_file` instead of validating a key and trusting what is
 * behind it.
 *
 * `Content-Type` is deliberately NOT set. The browser must write it itself
 * so the multipart boundary matches the body; setting it by hand is the
 * classic way to produce a request Django cannot parse.
 */
async function callForm<T>(
  method: string,
  path: string,
  form: FormData,
  authToken?: string | null,
): Promise<T> {
  const who: Who | null = authToken === undefined ? 'staff' : authToken === RIDER_SESSION ? 'rider' : null;
  // No Content-Type by hand: the browser writes the multipart boundary itself.
  const resp = who
    ? await bffFetch(who, method, path, { body: form })
    : await fetch(`${BASE}${path}`, { method, headers: { ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}) }, body: form });
  let json: any = null;
  try {
    json = await resp.json();
  } catch {
    /* empty response is fine */
  }
  if (!resp.ok) {
    const err = json?.error ?? {};
    const authored = typeof err.message === 'string' && err.message.trim() !== '';
    throw new ApiError(
      resp.status,
      err.code ?? 'UNKNOWN_ERROR',
      authored ? err.message : `HTTP ${resp.status}`,
      authored,
      typeof err.field === 'string' && err.field !== 'general' ? err.field : null,
      errorDetail(err),
    );
  }
  return (json?.data ?? json) as T;
}

/**
 * Fetch a file (a CSV export, a statement) through the session; a plain link cannot carry it.
 * A refusal comes back as the server's own JSON error, raised as an ApiError like any other call.
 */
export async function apiDownload(path: string, who: Who = 'staff'): Promise<{ blob: Blob; filename: string }> {
  const resp = await bffFetch(who, 'GET', path);
  if (!resp.ok) {
    let json: any = null;
    try {
      json = await resp.json();
    } catch {
      /* not JSON */
    }
    const err = json?.error ?? {};
    const authored = typeof err.message === 'string' && err.message.trim() !== '';
    noteSessionEnd(resp.status, who);
    throw new ApiError(
      resp.status,
      err.code ?? 'UNKNOWN_ERROR',
      authored ? err.message : `HTTP ${resp.status}`,
      authored,
      null,
    );
  }
  const disposition = resp.headers.get('Content-Disposition') ?? '';
  const match = /filename="?([^";]+)"?/.exec(disposition);
  return { blob: await resp.blob(), filename: match?.[1] ?? 'export.csv' };
}

/**
 * Open a file the API streams (a receipt PDF) in a new tab, from this site, never a storage link
 * (24 Dec, owner). The tab is opened before the wait so a popup blocker allows it.
 */
export async function openApiFile(path: string, who: Who = 'staff'): Promise<void> {
  const tab = typeof window === 'undefined' ? null : window.open('', '_blank');
  if (tab) tab.opener = null;
  try {
    const { blob } = await apiDownload(path, who);
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    tab?.close();
    throw e;
  }
}

/**
 * 29 Nov (review): public, rider and driver pages call the API through this, never `api`. No token
 * means the rider's session when there is one, else none: never the console's. `api.get(path)`
 * with no token is the console's session, which is how the booking page once reached /api/staff
 * in a browser that also held a staff sign-in (lib/session/noStaffProxyOnPublic.test.ts).
 */
const riderOrNone = (authToken?: string | null) =>
  authToken === undefined ? (signedIn('rider') ? RIDER_SESSION : null) : authToken;

export const publicApi = {
  get: <T,>(path: string, authToken?: string | null) => call<T>('GET', path, undefined, riderOrNone(authToken)),
  post: <T,>(path: string, body?: unknown, authToken?: string | null) => call<T>('POST', path, body, riderOrNone(authToken)),
  patch: <T,>(path: string, body?: unknown, authToken?: string | null) => call<T>('PATCH', path, body, riderOrNone(authToken)),
  put: <T,>(path: string, body?: unknown, authToken?: string | null) => call<T>('PUT', path, body, riderOrNone(authToken)),
  delete: <T,>(path: string, authToken?: string | null) => call<T>('DELETE', path, undefined, riderOrNone(authToken)),
  patchForm: <T,>(path: string, form: FormData, authToken?: string | null) => callForm<T>('PATCH', path, form, riderOrNone(authToken)),
  postForm: <T,>(path: string, form: FormData, authToken?: string | null) => callForm<T>('POST', path, form, riderOrNone(authToken)),
};

/** The console's paths: the only pages that may use the staff session (lib/session/adminHost.ts). */
export function onConsolePage(pathname: string): boolean {
  return pathname === '/ops' || pathname.startsWith('/ops/');
}

export const api = {
  get: <T,>(path: string, authToken?: string | null) =>
    call<T>('GET', path, undefined, authToken),
  post: <T,>(path: string, body?: unknown, authToken?: string | null) =>
    call<T>('POST', path, body, authToken),
  patch: <T,>(path: string, body?: unknown, authToken?: string | null) =>
    call<T>('PATCH', path, body, authToken),
  put: <T,>(path: string, body?: unknown, authToken?: string | null) =>
    call<T>('PUT', path, body, authToken),
  delete: <T,>(path: string, authToken?: string | null) =>
    call<T>('DELETE', path, undefined, authToken),
  patchForm: <T,>(path: string, form: FormData, authToken?: string | null) =>
    callForm<T>('PATCH', path, form, authToken),
  postForm: <T,>(path: string, form: FormData, authToken?: string | null) =>
    callForm<T>('POST', path, form, authToken),
};

// ---- Auth helpers ----

// The console does NOT declare a role. It used to send `role: 'admin'`, and the
// backend used to honour that -- which is the client half of the privilege
// escalation closed in the backend this week: a self-declared role was enough to
// be created as an operator. `POST /auth/otp/` now rejects any privileged role
// with HTTP 400, so sending it would simply break sign-in.
//
// Authority comes from the stored account (role admin AND is_staff, set only by
// `bootstrap_qa_operator` or the Django admin), never from what the client asks
// for. An operator signing in here is recognised because of what their account
// already is.
export async function requestOtp(phone: string) {
  return api.post<{ message?: string }>('/auth/otp/', { phone_number: phone });
}

export async function loginWithOtp(phone: string, otp: string) {
  // Field names are `token` / `refresh_token`, which is what the backend's
  // success envelope actually contains. This read `access` / `refresh`, so
  // `writeTokens` never fired: the login appeared to succeed, stored nothing, and
  // the console layout bounced straight back to /login. A silent sign-in loop,
  // and the reason nobody could get into this console.
  type LoginResp = { session?: boolean; user?: unknown };
  // Through the console's session route: the server keeps the tokens as cookies (14 Nov).
  const data = await api.post<LoginResp>('/auth/login/', {
    phone_number: phone,
    otp,
  });
  if (data?.session) {
    writeTokens();
  } else {
    throw new ApiError(
      200,
      'AUTH_NO_TOKEN',
      'Signed in but the server returned no token.',
    );
  }
  return data;
}

/** Where an operator's record was stored before 14 Nov; now only ever deleted. */
export const ADMIN_USER_KEY = 'saaradhi_admin_user';

export type OperatorUser = {
  id?: number | string;
  full_name?: string | null;
  email?: string | null;
  phone_number?: string | null;
  role?: string | null;
};

/** The signed-in operator as the sign-in answered, in memory only (never browser storage). */
export function readOperator(): OperatorUser | null {
  return (accountMemory.staff as OperatorUser | null) ?? null;
}

export type AdminLoginExtra = {
  /** The second factor, once `AUTH_MFA_REQUIRED` has asked for it. */
  mfaCode?: string;
  /**
   * One of the single-use recovery codes, INSTEAD of the authenticator
   * code, when the authenticator is lost. Sent as `recovery_code`: the
   * server checks that field against the recovery set only, consumes the
   * code, and answers with how many remain (`recovery_codes_remaining`,
   * `recovery_codes_low`). This screen used to post it as `mfa_code`,
   * which the server still accepts, but the field should say what it
   * carries.
   */
  recoveryCode?: string;
  /**
   * Why the emergency account is being used. The server demands it from a
   * break-glass account AFTER the password and the second factor, with
   * `AUTH_BREAK_GLASS_REASON_REQUIRED`; the console asks and resends.
   */
  reason?: string;
  /**
   * The replacement for a temporary password, once
   * `AUTH_PASSWORD_CHANGE_REQUIRED` has asked for one.
   *
   * THE CHANGE RIDES ON THE SIGN-IN ITSELF. The server refuses to mint a
   * token on a temporary password at all, so at this point there is no
   * bearer token and `/auth/password/change/` cannot be called; the only
   * way through is this same request with `new_password` added. The gates
   * run in order -- credentials, second factor, break-glass reason, then
   * the password -- so whatever the earlier gates asked for is sent again
   * alongside it. A weak choice, or the temporary password again, comes
   * back as 400 `AUTH_PASSWORD_WEAK` and the person picks another.
   */
  newPassword?: string;
};

/**
 * Sign an operator in with an email address (or phone) and a password.
 *
 * THE CONSOLE HAD NO PASSWORD DOOR. Its only sign-in was phone + one-time
 * code, the same OTP route the rider apps use. An operator account created
 * with an email address and a password -- which is how `admin@saaradhigo.com`
 * exists -- had nothing it could sign in to: the code route is keyed on a
 * phone number, and `/auth/admin/login/` only accepted a phone number too.
 *
 * `/auth/admin/login/` now takes either identifier. It is the right endpoint
 * rather than `/auth/email/login/` because it is the one that enforces
 * `is_operator` BEFORE minting a token, so a token from it always represents
 * an account allowed to operate the platform.
 */
export type AdminLoginResult = {
  /** The server kept the tokens as HttpOnly cookies (14 Nov); none reach this page. */
  session?: boolean;
  user?: OperatorUser;
  /**
   * Present on exactly ONE sign-in: the first token after the
   * authenticator is confirmed, and on a regeneration. The server never
   * returns them again, so whatever is shown from this must be shown now.
   */
  recovery_codes?: string[];
  recovery_codes_notice?: string;
  /** After a recovery code was spent: how many are left, and whether that is few. */
  recovery_codes_remaining?: number;
  recovery_codes_low?: boolean;
};

export async function adminLoginWithPassword(
  identifier: string,
  password: string,
  { mfaCode, recoveryCode, reason, newPassword }: AdminLoginExtra = {},
): Promise<AdminLoginResult> {
  const looksLikeEmail = identifier.includes('@');
  const data = await api.post<AdminLoginResult>(
    '/auth/admin/login/',
    {
      ...(looksLikeEmail
        ? { email: identifier.trim() }
        : { phone_number: identifier.trim() }),
      password,
      ...(mfaCode ? { mfa_code: mfaCode } : {}),
      ...(recoveryCode ? { recovery_code: recoveryCode } : {}),
      ...(reason ? { reason } : {}),
      ...(newPassword ? { new_password: newPassword } : {}),
    },
    // Through the console's session route (undefined), which keeps the tokens as cookies.
    undefined,
  );
  if (!data?.session) {
    throw new ApiError(
      200,
      'AUTH_NO_TOKEN',
      'Signed in but the server returned no token.',
    );
  }
  writeTokens();
  // In memory only: the console reads the operator from /admin-access/me/ after a reload.
  if (data.user) accountMemory.staff = data.user;
  return data;
}

/**
 * Replace the SIGNED-IN operator's password.
 *
 * `/auth/password/change/` needs a bearer token: it checks the current
 * password server-side and applies the same strength rules as sign-up
 * (`AUTH_PASSWORD_WEAK` names what was wrong). It is NOT the forced change
 * at first sign-in -- no token exists then; that goes through
 * `adminLoginWithPassword` with `newPassword`.
 */
export async function changePassword(currentPassword: string, newPassword: string) {
  return api.post<{ message?: string }>('/auth/password/change/', {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

// ---- The operator's own second factor ----

/**
 * How many recovery codes were left after the last sign-in that spent one,
 * kept for THIS browser session so the console can say so on its first
 * page. The sign-in page cannot show it: the next thing it does is leave.
 * Cleared when dismissed or when a fresh set is issued.
 */
export const RECOVERY_LOW_KEY = 'saaradhi_recovery_codes_low';
/** Fired on `window` when the note changes, so a banner already on screen follows. */
export const RECOVERY_LOW_EVENT = 'saaradhi:recovery-codes-low';

export function readRecoveryLow(): number | null {
  try {
    const raw = window.sessionStorage.getItem(RECOVERY_LOW_KEY);
    if (raw === null || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function writeRecoveryLow(remaining: number | null) {
  try {
    if (remaining === null) window.sessionStorage.removeItem(RECOVERY_LOW_KEY);
    else window.sessionStorage.setItem(RECOVERY_LOW_KEY, String(remaining));
  } catch {
    /* no storage: the notice is simply not shown */
  }
  try {
    window.dispatchEvent(new Event(RECOVERY_LOW_EVENT));
  } catch {
    /* not in a browser */
  }
}

export type MfaStatus = {
  /** False only outside production, where `ADMIN_MFA_REQUIRED` may be off. */
  mfa_enabled: boolean;
  /** A confirmed authenticator. */
  enrolled: boolean;
  /** An authenticator set up in a shell and not yet confirmed at sign-in. */
  pending: boolean;
  recovery_codes_remaining: number;
  recovery_codes_low: boolean;
};

/** `GET /auth/admin/mfa/status/`: the caller's own state, counts and booleans only. */
export async function fetchMfaStatus() {
  return api.get<MfaStatus>('/auth/admin/mfa/status/');
}

export type RecoveryCodesIssued = {
  recovery_codes: string[];
  recovery_codes_notice?: string;
  recovery_codes_remaining: number;
  recovery_codes_low: boolean;
};

/**
 * Replace the caller's recovery codes. Needs a LIVE authenticator code --
 * a recovery code is refused (`AUTH_INVALID_CODE`, 403) -- and returns the
 * new set exactly once. Every previous code is dead from this moment.
 */
export async function regenerateRecoveryCodes(mfaCode: string) {
  return api.post<RecoveryCodesIssued>('/auth/admin/mfa/recovery-codes/regenerate/', {
    mfa_code: mfaCode,
  });
}
