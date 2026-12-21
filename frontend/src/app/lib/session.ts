// Shared session helpers: the stored token, the signed-in user, and where each role lands.
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000';
export const TOKEN_KEY = 'erp_access_token';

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

/** Stores a new token, e.g. the one returned after changing the password. */
export function storeToken(token: string) {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Storage unavailable: the session lasts until the page is reloaded.
  }
}

export function getToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function clearSession() {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Storage unavailable: nothing to clear.
  }
}

/** Reads the (unverified) claims in the stored token. Only used to choose UI, never for access decisions. */
export function tokenClaims(token: string | null = getToken()): SessionUser | null {
  if (!token) return null;
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload));
    return {
      id: claims.sub,
      email: claims.email,
      scope: claims.scope,
      isTenantAdmin: Boolean(claims.isTenantAdmin),
      isPlatformAdmin: Boolean(claims.isPlatformAdmin),
    };
  } catch {
    return null;
  }
}

/** Fresh profile from the backend; returns null if the session is no longer valid. */
export async function fetchCurrentUser(): Promise<SessionUser | null> {
  const token = getToken();
  if (!token) return null;
  const response = await fetch(`${API_BASE_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Profile could not be loaded');
  return response.json();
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

function subscribeToStorage(onChange: () => void) {
  window.addEventListener('storage', onChange);
  return () => window.removeEventListener('storage', onChange);
}

/** The stored token (null during server rendering). Updates if another tab signs in or out. */
export function useStoredToken(): string | null {
  return useSyncExternalStore(subscribeToStorage, getToken, () => null);
}

/**
 * The signed-in user: shown straight away from the token's claims, then replaced by the
 * server profile (name, designation, tenant, current admin rights). Null when signed out.
 */
export function useCurrentUser(): SessionUser | null {
  const token = useStoredToken();
  const claims = useMemo(() => tokenClaims(token), [token]);
  const [profile, setProfile] = useState<{ token: string; user: SessionUser } | null>(null);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchCurrentUser()
      .then((user) => { if (!cancelled && user) setProfile({ token, user }); })
      .catch(() => { /* Backend unreachable: keep the token-based identity. */ });
    return () => { cancelled = true; };
  }, [token]);

  return profile && profile.token === token ? profile.user : claims;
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
async function requiresPasswordChange(response: Response): Promise<boolean> {
  if (response.status !== 403) return false;
  try {
    const body = await response.clone().json();
    return body?.code === 'PASSWORD_CHANGE_REQUIRED';
  } catch {
    return false;
  }
}

/**
 * Sends the user to the sign-in page when any API call reports that the session
 * is no longer valid (401), instead of leaving an error on the page. Installed once,
 * when the app loads, so it also covers the first requests a page makes.
 */
export function installSessionExpiryHandler() {
  if (expiryHandlerInstalled || typeof window === 'undefined') return;
  expiryHandlerInstalled = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await originalFetch(input, init);
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const isApiCall = url.startsWith(API_BASE_URL);
    const isLoginCall = isApiCall && url.slice(API_BASE_URL.length).startsWith('/auth/') && !url.endsWith('/auth/me');
    const onLoginPage = window.location.pathname.startsWith('/login');

    // Pages often fire several requests at once; only the first 401 redirects, so the
    // reason and destination are based on the session as it was.
    if (response.status === 401 && isApiCall && !isLoginCall && !onLoginPage && !redirectingToSignIn) {
      redirectingToSignIn = true;
      const hadSession = Boolean(getToken());
      const scope = tokenClaims()?.scope ?? (window.location.pathname.startsWith('/platform-admin') ? 'PLATFORM_ADMIN' : 'TENANT_USER');
      clearSession();
      const params = new URLSearchParams({
        next: window.location.pathname + window.location.search,
        reason: hadSession ? 'expired' : 'signin',
      });
      // A full page load (not router.push) deliberately discards every page's in-memory state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${loginPathFor(scope)}?${params.toString()}`);
    }

    const onPasswordPage = window.location.pathname.startsWith(CHANGE_PASSWORD_PATH);
    if (isApiCall && !onPasswordPage && !onLoginPage && !redirectingToPasswordChange && (await requiresPasswordChange(response))) {
      redirectingToPasswordChange = true;
      const params = new URLSearchParams({ next: window.location.pathname + window.location.search });
      // A full page load, as above, so no page keeps running with refused requests.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`${CHANGE_PASSWORD_PATH}?${params.toString()}`);
    }
    return response;
  };
}
