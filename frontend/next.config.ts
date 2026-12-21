import type { NextConfig } from "next";
import path from "node:path";

const isDev = process.env.NODE_ENV === "development";
// The browser may only send API requests to the backend this frontend is built for.
const apiOrigin = new URL(process.env.NEXT_PUBLIC_API_URL || "http://localhost:3000").origin;
const apiIsHttps = apiOrigin.startsWith("https://");

// Content-Security-Policy without nonces, as in node_modules/next/dist/docs/app/guides/content-security-policy.md.
// 'unsafe-inline' scripts are still allowed because Next.js injects inline scripts; a nonce-based policy
// can replace it when sessions move to HttpOnly cookies (security audit SEC-06).
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  `connect-src 'self' ${apiOrigin}${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  // Only upgrade when the API itself is served over HTTPS; on local http it would break API calls.
  ...(apiIsHttps ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // Browsers ignore HSTS on plain http, so it is safe to send everywhere; it takes effect once served over HTTPS.
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
