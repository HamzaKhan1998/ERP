// Security headers for the frontend. The Content-Security-Policy is built per request in proxy.ts
// (it needs a fresh nonce); the rest are static and set in next.config.ts.

const isDev = process.env.NODE_ENV === 'development';
// The browser may only send API requests to the backend this frontend is built for.
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000').origin;
const apiIsHttps = apiOrigin.startsWith('https://');

/**
 * Scripts run only with this request's nonce ('strict-dynamic' lets those scripts load the app's
 * other chunks). Inline styles stay allowed: React style attributes need them, and styles cannot run code.
 */
export function contentSecurityPolicy(nonce: string): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src 'self' ${apiOrigin}${isDev ? ' ws: wss:' : ''}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only upgrade when the API itself is served over HTTPS; on local http it would break API calls.
    ...(apiIsHttps ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

export const staticSecurityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
  // Browsers ignore HSTS on plain http, so it is safe to send everywhere; it takes effect once served over HTTPS.
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];
