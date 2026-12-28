# Browser / UI observations — 2026-12-28

Local run: `npm run dev` on `http://localhost:3100`, driven with ego-browser (task space `startfund-ui-audit`, closed after the pass). No production traffic. Login-required surfaces were not exercised because local env has no auth secrets and the operator token is unset.

## Security-relevant checks that held
- `/login?next=...&email=...` reflects `next` and `email` safely: React escapes; `"><img src=x onerror=alert(1)>` rendered as input text, no element injected, no dialog.
- `next=//evil.example/x` is normalized by `accountCallback` before use; no open redirect observed.
- Landing HTML and `/login` carry nonce CSP, `X-Frame-Options: DENY`, `nosniff`, Referrer-Policy, Permissions-Policy.
- `/api/catalog`, `/api/assistant`, `/api/share` without cookies return 401 from the proxy; `/api/v1/search` 401 + `WWW-Authenticate: Bearer`; `/s/doesnotexist` renders the friendly not-found page.
- `X-Powered-By: Next.js` is present; no HSTS header locally (see V16).

## UI / non-security issues
- `/admin/sign-in` returns 404 when `RADAR_ADMIN_TOKEN` is unset (`app/admin/sign-in/page.tsx` calls `notFound()`). Expected by code, but the proxy whitelists the path; document that operators need `ADMIN_EMAILS` or the token.
- `/pricing` redirects unauthenticated users to `/login?next=%2Fpricing` because `publicPages` does not include `/pricing`; landing links use `/#pricing`. Nav mismatch, not a vulnerability. Confirm whether `/pricing` is meant to be public.
- `/admin` unauthenticated redirects to `/login?next=%2Fadmin`; admin access page is `/admin/access`.
- Local browser profile carried a leftover `__session` JWT (another local app on `localhost:5173`) to `localhost:3100`. Cookies are port-agnostic, so any localhost app sees it. Test-browser hygiene only; not a Startfund issue. Value not recorded.
- `/robots.txt`, `/sitemap.xml`, `/.well-known/oauth-protected-resource` respond; `/.well-known/oauth-authorization-server` fails locally because `BETTER_AUTH_URL` is unset (works in production per code).
