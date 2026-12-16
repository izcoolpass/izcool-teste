import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { LEGACY_REDIRECTS } from "./src/shared/config/legacy-redirects";

const isProduction = process.env.APP_ENV === "production";

/** Static security headers. The CSP is per-request (nonce) and is set in src/proxy.ts. */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-site" },
  {
    key: "Permissions-Policy",
    value: "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  ...(isProduction
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // PostHog's proxy paths (/ingest/e/, /ingest/flags/…) need their trailing slash untouched.
  skipTrailingSlashRedirect: true,
  reactStrictMode: true,
  typedRoutes: true,
  experimental: {
    // Member photos are â‰¤5 MB; the multipart envelope needs a little headroom.
    serverActions: { bodySizeLimit: "6mb" },
    proxyClientMaxBodySize: "6mb",
  },
  async redirects() {
    return LEGACY_REDIRECTS;
  },
  async rewrites() {
    // PostHog EU behind our own origin (CSP connect-src stays 'self'). The static rule must come first.
    return [
      { source: "/ingest/static/:path*", destination: "https://eu-assets.i.posthog.com/static/:path*" },
      { source: "/ingest/:path*", destination: "https://eu.i.posthog.com/:path*" },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      // The browser must always check for a new worker (D92); it is tiny.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }] },
      // The static offline page (D92, D93) runs only its own offline.js; it skips the proxy, so its CSP is here.
      {
        source: "/offline.html",
        headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" }],
      },
    ];
  },
};

const sentryAuthToken = process.env.SENTRY_AUTH_TOKEN;

export default withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  // Events reach Sentry through our own origin; the proxy matcher skips this path.
  tunnelRoute: "/monitoring",
  // Source maps are uploaded only when a token exists; without it the build neither warns nor fails.
  // (org/project are read from SENTRY_ORG / SENTRY_PROJECT by the plugin.)
  sourcemaps: { disable: !sentryAuthToken },
  ...(sentryAuthToken ? { authToken: sentryAuthToken } : {}),
});
