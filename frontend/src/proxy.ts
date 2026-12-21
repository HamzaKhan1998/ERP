import { NextRequest, NextResponse } from 'next/server';
import { contentSecurityPolicy } from './security-headers';

/**
 * Gives every page view a fresh, unguessable nonce and a Content-Security-Policy that runs only
 * scripts carrying it, following node_modules/next/dist/docs/app/guides/content-security-policy.md.
 * Next.js reads the nonce from the request's policy and adds it to its own scripts, so a script
 * injected into a page (cross-site scripting) does not run. Pages are rendered per request for this
 * (see the root layout).
 */
export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64');
  const policy = contentSecurityPolicy(nonce);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', policy);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy);
  return response;
}

export const config = {
  matcher: [
    // Pages only: not static files, images, or link prefetches.
    {
      source: '/((?!_next/static|_next/image|favicon.ico).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
