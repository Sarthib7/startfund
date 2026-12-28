import type { NextConfig } from "next";

// CSP is set per request in proxy.ts (nonce-based) for HTML routes.
export const securityHeaders = [
 { key: "X-Frame-Options", value: "DENY" },
 { key: "X-Content-Type-Options", value: "nosniff" },
 { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
 { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()" },
 { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
];

// HTML document routes only — skip /api so JSON handlers keep their own headers.
export const htmlSecurityHeaders = [
 {
  source: "/((?!api/|_next/static|_next/image|favicon.ico).*)",
  headers: securityHeaders,
 },
];

export const apiSecurityHeaders = [
 { source: "/api/(.*)", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }, { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }] },
];

// RFC 8288 link to the markdown representation of the public landing page.
// The API catalog is NOT advertised here: Next applies same-source header rules
// with setHeader, so a second `Link` value would overwrite this one. The
// catalog stays discoverable at its RFC 9727 well-known path.
export const homepageLinkHeaders = [
 { source: "/", headers: [{ key: "Link", value: '</agent-markdown>; rel="alternate"; type="text/markdown"' }] },
];

const config: NextConfig = {
 // In development, keep Next's badge off the account controls at the bottom left.
 devIndicators: { position: "bottom-right" },
 poweredByHeader: false,
 headers() {
  return [...homepageLinkHeaders, ...htmlSecurityHeaders, ...apiSecurityHeaders];
 },
};

export default config;
