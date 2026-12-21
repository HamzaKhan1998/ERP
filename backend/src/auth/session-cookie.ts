import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { CookieOptions, Request } from 'express';

/**
 * Sign-in sessions live on the server (the Session table). The browser holds only a random token
 * in an HttpOnly cookie, which page scripts cannot read, so an injected script cannot steal it.
 */

/** A session ends 8 hours after sign-in, or after 2 hours without any request. */
export const SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
export const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
/** lastSeenAt is written at most once a minute per session. */
export const SESSION_TOUCH_MS = 60 * 1000;

export const CSRF_HEADER = 'x-csrf-token';

/** Methods that change data and therefore need the CSRF header. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
export const needsCsrfCheck = (method: string) => !SAFE_METHODS.has(method.toUpperCase());

/**
 * Secure cookies are only sent over HTTPS, so they are on in production and off on a developer's
 * http://localhost. COOKIE_SECURE=true forces them on elsewhere (for example a staging server).
 */
export function cookiesAreSecure(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' || env.COOKIE_SECURE === 'true';
}

/**
 * With HTTPS the `__Host-` prefix makes the browser refuse the cookie unless it is Secure, has
 * Path=/ and no Domain, so another subdomain cannot set or overwrite it.
 */
export function sessionCookieName(env: NodeJS.ProcessEnv = process.env): string {
  return cookiesAreSecure(env) ? '__Host-erp_session' : 'erp_session';
}

/**
 * SameSite=Strict: the browser sends the cookie only on requests started by a page of the same
 * site (the app at app.example.com calling api.example.com, or localhost:3001 calling localhost:3000),
 * never from another website.
 */
export function sessionCookieOptions(env: NodeJS.ProcessEnv = process.env): CookieOptions {
  return {
    httpOnly: true,
    secure: cookiesAreSecure(env),
    sameSite: 'strict',
    path: '/',
    maxAge: SESSION_LIFETIME_MS,
  };
}

/** 256 random bits, URL-safe. */
export const newSecret = () => randomBytes(32).toString('base64url');

/** Only this hash is stored, so a copy of the database does not contain usable session tokens. */
export const hashSessionToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Reads the session token from the request's Cookie header. */
export function sessionTokenFrom(request: Request, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const header = request.headers.cookie;
  if (!header) return undefined;
  const name = sessionCookieName(env);
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    if (part.slice(0, separator).trim() !== name) continue;
    const value = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/** Constant-time comparison, so response timing does not reveal how much of a guess was right. */
export function sameSecret(expected: string, received: string | string[] | undefined): boolean {
  if (typeof received !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}
