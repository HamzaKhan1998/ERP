import type { NextConfig } from "next";
import path from "node:path";
import { staticSecurityHeaders } from "./src/security-headers";

// The Content-Security-Policy is set per request, with a nonce, in src/proxy.ts.
const nextConfig: NextConfig = {
  turbopack: {
    root: path.join(__dirname),
  },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: staticSecurityHeaders }];
  },
};

export default nextConfig;
