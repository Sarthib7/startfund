// Per-request CSP for HTML responses. The nonce is generated in proxy.ts and
// passed to Next through the request's Content-Security-Policy header.
// No 'unsafe-eval' in production; 'unsafe-inline' is never allowed for scripts.
export function createContentSecurityPolicy(nonce: string, dev = process.env.NODE_ENV === "development") {
 return [
  "default-src 'self'",
  `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
  // Inline style attributes stay allowed for React style props (widths, delays,
  // etc.); style elements and stylesheets follow the nonce in production.
  dev
   ? "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com"
   : `style-src 'self' 'nonce-${nonce}' https://fonts.googleapis.com`,
  ...(dev ? [] : ["style-src-attr 'unsafe-inline'"]),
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
}
