// Shared session helpers: who is signed in, the CSRF token, and where each role lands.
//
// The session itself is an HttpOnly cookie set by the API, which page scripts cannot read. The
// browser keeps only a copy of the signed-in user's profile (to draw the header before the API
// answers) and the session's CSRF token, which every change request sends in X-CSRF-Token.
import { useEffect, useState, useSyncExternalStore } from 'react';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
const PROFILE_KEY = 'erp_session_user';
const CSRF_KEY = 'erp_csrf_token';
/** Where the old JWT was kept before sessions moved to cookies; removed on load. */
const LEGACY_TOKEN_KEY = 'erp_access_token';

export type SessionScope = 'TENANT_USER' | 'PLATFORM_ADMIN';

export interface SessionUser {
  id?: string;
  email: string;
  name?: string;
  designation?: string | null;
  scope: SessionScope;
  isTenantAdmin: boolean;
  isPlatformAdmin: boolean;
  /** The account still has a password someone else chose; only the change-password page works. */
  mustChangePassword?: boolean;
  tenant?: { name: string; subdomain: string } | null;
}

export const CHANGE_PASSWORD_PATH = '/account/password';

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // Storage unavailable: the app still works until the page is reloaded.
  }
}

/** Keeps what a sign-in (or password change) returned: the CSRF token and the user's profile. */
export function storeSession(session: { csrfToken: string; user: SessionUser }) {
  writeStorage(CSRF_KEY, session.csrfToken);
  writeStorage(PROFILE_KEY, JSON.stringify(session.user));
  window.dispatchEvent(new Event('erp-session'));
}

/** Forgets the signed-in user in this browser (the server session is ended by signOut). */
export function clearSession() {
  writeStorage(CSRF_KEY, null);
  writeStorage(PROFILE_KEY, null);
  writeStorage(LEGACY_TOKEN_KEY, null);
  window.dispatchEvent(new Event('erp-session'));
}

export function getCsrfToken(): string | null {
  return readStorage(CSRF_KEY);
}

let cachedProfileText: string | null = null;
let cachedProfile: SessionUser | null = null;

/**
 * The profile stored at sign-in, or null when nobody is signed in in this browser. Only used to
 * choose what to show; the API decides what the user may do.
 */
export function getStoredUser(): SessionUser | null {
  const text = readStorage(PROFILE_KEY);
  if (text !== cachedProfileText) {
    cachedProfileText = text;
    try {
      cachedProfile = text ? (JSON.parse(text) as SessionUser) : null;
    } catch {
      cachedProfile = null;
    }
  }
  return cachedProfile;
}

/** Fresh profile from the backend; returns null if the session is no longer valid. */
export async function fetchCurrentUser(): Promise<SessionUser | null> {
  if (!getStoredUser()) return null;
  const response = await fetch(`${API_BASE_URL}/auth/me`);
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Profile could not be loaded');
  const { csrfToken, ...user } = await response.json();
  if (typeof csrfToken === 'string' && csrfToken !== getCsrfToken()) writeStorage(CSRF_KEY, csrfToken);
  return user as SessionUser;
}

/** Ends the session on the server, forgets it here, and opens the sign-in page. */
export async function signOut(everywhere = false) {
  const scope = getStoredUser()?.scope;
  try {
    await fetch(`${API_BASE_URL}/auth/${everywhere ? 'logout-all' : 'logout'}`, { method: 'POST' });
  } catch {
    // Backend unreachable: the session cookie still expires on its own.
  }
  clearSession();
  // A full page load discards every page's in-memory state.
  window.location.assign(loginPathFor(scope));
}

export function loginPathFor(scope: SessionScope | undefined) {
  return scope === 'PLATFORM_ADMIN' ? '/login/platform-admin' : '/login';
}

/** The page each role should see first after signing in. */
export function landingPathFor(user: Pick<SessionUser, 'scope' | 'isTenantAdmin' | 'designation'>) {
  // The home page adapts to each role (approvals for approvers, reviews for GMs and
  // Management Representatives, tenant health for the Platform Admin), so everyone starts there.
  void user;
  return '/';
}

/** Accepts a post-login redirect only if it is a path on this site. */
export function safeNextPath(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\') || value.startsWith('/login')) return null;
  if (value.startsWith(CHANGE_PASSWORD_PATH)) return null;
  return value;
}

/** Where to go after signing in: back to the page that asked for sign-in, else the role's landing page. */
export function postLoginPath(user: Pick<SessionUser, 'scope' | 'isTenantAdmin' | 'designation' | 'mustChangePassword'>) {
  const next = safeNextPath(new URLSearchParams(window.location.search).get('next'));
  const destination = next ?? landingPathFor(user);
  // Accounts with a password someone else chose must pick their own before anything else.
  if (user.mustChangePassword) return `${CHANGE_PASSWORD_PATH}?${new URLSearchParams({ next: destination }).toString()}`;
  return destination;
}

/** Message for the sign-in page when the user was sent there by the expiry handler. */
export function signInReasonMessage(): string | null {
  const reason = new URLSearchParams(window.location.search).get('reason');
  if (reason === 'expired') return 'Your session has ended. Please sign in again.';
  if (reason === 'signin') return 'Please sign in to continue.';
  return null;
}

const noSubscription = () => () => {};

function subscribeToSession(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener('erp-session', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener('erp-session', onChange);
  };
}

/** The profile stored at sign-in (null during server rendering). Updates if another tab signs in or out. */
export function useStoredUser(): SessionUser | null {
  return useSyncExternalStore(subscribeToSession, getStoredUser, () => null);
}

/**
 * The signed-in user: shown straight away from the profile stored at sign-in, then replaced by
 * the server profile (name, designation, tenant, current admin rights). Null when signed out.
 */
export function useCurrentUser(): SessionUser | null {
  const stored = useStoredUser();
  const [profile, setProfile] = useState<{ stored: SessionUser; user: SessionUser } | null>(null);

  useEffect(() => {
    if (!stored) return;
    let cancelled = false;
    fetchCurrentUser()
      .then((user) => { if (!cancelled && user) setProfile({ stored, user }); })
      .catch(() => { /* Backend unreachable: keep the stored profile. */ });
    return () => { cancelled = true; };
  }, [stored]);

  return profile && profile.stored === stored ? profile.user : stored;
}

/** How a user is described under their name: their role or designation. */
/**
 * Who may read the audit log; the API enforces the same rule. The log records every user's
 * actions, so it is limited to Platform Admins, Tenant Admins, and the Management Representative.
 */
export function canViewAuditLog(user: Pick<SessionUser, 'scope' | 'isTenantAdmin' | 'designation'> | null): boolean {
  return Boolean(user && (user.scope === 'PLATFORM_ADMIN' || user.isTenantAdmin || user.designation === 'Management Representative'));
}

export function roleLabel(user: SessionUser): string {
  if (user.scope === 'PLATFORM_ADMIN') return 'Platform Admin';
  if (user.isTenantAdmin) return 'Tenant Admin';
  return user.designation ?? user.email;
}

/** False during server rendering and hydration, true once running in the browser. */
export function useIsClient(): boolean {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

/** A query-string value from the current URL (null during server rendering). */
export function useQueryParam(name: string): string | null {
  return useSyncExternalStore(noSubscription, () => new URLSearchParams(window.location.search).get(name), () => null);
}

/** The sign-in page's reason message, read from the URL once in the browser. */
export function useSignInReason(): string | null {
  return useSyncExternalStore(noSubscription, signInReasonMessage, () => null);
}

let expiryHandlerInstalled = false;
let redirectingToSignIn = false;
let redirectingToPasswordChange = false;

/** The API refuses everything but the change-password call until the user picks their own password. */
async function errorCode(response: Response): Promise<string | undefined> {
  if (response.status !== 403) return undefined;
  try {
    const body = await response.clone().json();
    return typeof body?.code === 'string' ? body.code : undefined;
  } catch {
    return undefined;
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Wraps fetch for every call to the API: sends the session cookie, adds the CSRF token to
 * requests that change data, and sends the user to the sign-in page when the session has
 * ended (401) or to the change-password page when that is required. Installed once, when the
 * app loads, so it also covers the first requests a page makes.
 */
export function installSessionExpiryHandler() {
  if (expiryHandlerInstalled || typeof window === 'undefined') return;
  expiryHandlerInstalled = true;
  // Sessions no longer use a token in local storage.
  writeStorage(LEGACY_TOKEN_KEY, null);

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isApiCall = url.startsWith(API_BASE_URL);
    if (!isApiCall) return originalFetch(input, init);

    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const send = (csrfToken: string | null) => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
      if (!SAFE_METHODS.has(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken);
      return originalFetch(input, { ...init, headers, credentials: 'include' });
    };

    let response = await send(getCsrfToken());
    // A token from an older session (for example after signing in again in another tab): fetch
    // the current one and try once more.
    if (!SAFE_METHODS.has(method) && (await errorCode(response)) === 'CSRF_TOKEN_INVALID') {
      const me = await originalFetch(`${API_BASE_URL}/auth/me`, { credentials: 'include' });
      if (me.ok) {
        const { csrfToken } = await me.json();
        if (typeof csrfToken === 'string') {
          writeStorage(CSRF_KEY, csrfToken);
          response = await send(csrfToken);
        }
      }
    }

    const path = url.slice(API_BASE_URL.length);
    const isLoginCall = path.startsWith('/auth/') && !path.startsWith('/auth/me');
    const onLoginPage = window.location.pathname.startsWith('/login');

    // Pages often fire several requests at once; only the first 401 redirects, so the
    // reason and destination are based on the session as it was.
    if (response.status === 401 && !isLoginCall && !onLoginPage && !redirectingToSignIn) {
      redirectingToSignIn = true;
      const stored = getStoredUser();
      const scope = stored?.scope ?? (window.location.pathname.startsWith('/platform-admin') ? 'PLATFORM_ADMIN' : 'TENANT_USER');
      clearSession();
      const params = new URLSearchParams({
        next: window.location.pathname + window.location.search,
        reason: stored ? 'expired' : 'signin',
      });
      // A full page load (not router.push) deliberately discards every page's in-memory state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${loginPathFor(scope)}?${params.toString()}`);
    }

    const onPasswordPage = window.location.pathname.startsWith(CHANGE_PASSWORD_PATH);
    if (!onPasswordPage && !onLoginPage && !redirectingToPasswordChange && (await errorCode(response)) === 'PASSWORD_CHANGE_REQUIRED') {
      redirectingToPasswordChange = true;
      const params = new URLSearchParams({ next: window.location.pathname + window.location.search });
      // A full page load, as above, so no page keeps running with refused requests.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${CHANGE_PASSWORD_PATH}?${params.toString()}`);
    }
    return response;
  };
}
