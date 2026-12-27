import type { NextConfig } from "next";

// Compatible with App Router + Geist (next/font/google may touch Google Fonts CDNs).
// No 'unsafe-eval'. 'unsafe-inline' covers Next inline bootstrapping without nonces.
export const contentSecurityPolicy = [
 "default-src 'self'",
 "script-src 'self' 'unsafe-inline'",
 "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
 "font-src 'self' https://fonts.gstatic.com data:",
 "img-src 'self' data: blob:",
 "connect-src 'self'",
 "frame-ancestors 'none'",
 "base-uri 'self'",
 // Omit form-action: the no-JS OAuth consent form posts and then 303-redirects
 // to the MCP client's redirect_uri (loopback / custom schemes). Chrome applies
 // form-action to those redirects, so 'self' would block Claude/Cursor consent.
 "object-src 'none'",
 "upgrade-insecure-requests",
].join("; ");

export const securityHeaders = [
 { key: "Content-Security-Policy", value: contentSecurityPolicy },
 { key: "X-Frame-Options", value: "DENY" },
 { key: "X-Content-Type-Options", value: "nosniff" },
 { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
 { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()" },
];

// HTML document routes only — skip /api so JSON handlers keep their own headers.
export const htmlSecurityHeaders = [
 {
  source: "/((?!api/|_next/static|_next/image|favicon.ico).*)",
  headers: securityHeaders,
 },
];

export const apiSecurityHeaders = [
 { source: "/api/(.*)", headers: [{ key: "X-Content-Type-Options", value: "nosniff" }] },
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
 headers() {
  return [...homepageLinkHeaders, ...htmlSecurityHeaders, ...apiSecurityHeaders];
 },
};

export default config;
