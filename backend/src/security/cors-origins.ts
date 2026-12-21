/** Frontend address used on a developer's machine when CORS_ORIGINS is not set. */
const DEVELOPMENT_ORIGINS = ['http://localhost:3001', 'http://127.0.0.1:3001'];

/**
 * The browser origins allowed to call this API (CORS). Set CORS_ORIGINS to a comma-separated
 * list, for example "https://app.example.com". With NODE_ENV=production the backend will not
 * start without it, so a server can never fall back to allowing every website.
 */
export function resolveCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const configured = (env.CORS_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  for (const origin of configured) {
    if (origin === '*') throw new Error('CORS_ORIGINS cannot be "*"; list the exact frontend origins');
    let parsed: URL;
    try {
      parsed = new URL(origin);
    } catch {
      throw new Error(`CORS_ORIGINS entry "${origin}" is not a valid origin such as https://app.example.com`);
    }
    if (parsed.origin !== origin) {
      throw new Error(`CORS_ORIGINS entry "${origin}" must be an origin only (scheme, host, and port; no path)`);
    }
  }

  if (configured.length) return configured;
  if (env.NODE_ENV === 'production') {
    throw new Error('CORS_ORIGINS is not set. With NODE_ENV=production list the frontend origins, for example CORS_ORIGINS=https://app.example.com');
  }
  return DEVELOPMENT_ORIGINS;
}
