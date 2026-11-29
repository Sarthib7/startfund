# Startfund handoff

## Current production

- [Startfund](https://startfund.ironvale.llc/) and [the Vercel alias](https://startfund-one.vercel.app/) serve `main` at `cc442e9` (PR #14, `devin/release-integration`), Vercel deployment `dpl_XHyK641W5LiXX4xYMX729ufGToRa`, `READY`. Release checks reported 3 passed, 0 failed. Local Node 24 verification reported 91 passing tests and a successful production build, including the Eve server build and Next.js type checking.
- The public root is a waitlist; the radar lives at `/app`. Anonymous users can reach `/login`, the public waitlist endpoint, `/s/` reports and their images, the Stripe webhook, and Eve health. Radar, catalog, pricing, and browser access to admin are private. `/admin/sign-in` is the public operator shell; its data and actions still require the operator token. No Vercel SSO or password protection was configured when checked; the application enforces the beta gate.
- PRs #8 (updates), #9 (brand), #11 (Innovate UK dates), #12 (open-source programs), #13 (CI), and #14 (integration) are merged. Stacked PR #10 is closed; its invite branch tip is on `main`. All six integration branch tips are on `main`. PR #2 squash-merged the government grants/tenders branch with an identical tree; its non-ancestor commit count does not indicate missing work.
- The integration retained both the Folio Turn brand and catalog source rows, and both the auth and update quotas. The old Vercel beta failure on `d4a3b5f` was `TS2345` and `TS2339` in `tests/beta-auth.test.ts`; `33f2efc` corrected the test/API mismatch. The current release does not reproduce that build failure.

## Production evidence

- A production operator minted a one-time invite (`201`); browser sign-in reached `/app`, and scanning `https://rillet.com` returned 9 ranked matches with a top fit of 77/100. The authenticated catalog rendered with 60 listings. The [public Rillet report](https://startfund-one.vercel.app/s/twRs-VVV4hnnf9r2BckAuXMPZjq0rzIG) and its advertised 1200 × 630 PNG Open Graph image returned `200` without cookies.
- Production Turso has a populated `signal_events` table. Local SQLite tests cover backfill and triggers; the read-only production schema check does not prove completeness of the backfill or verify new trigger writes.
- Production Stripe remains in test mode at $9/month with the production webhook and test Customer Portal enabled. An invited browser got `200` with billing enabled and reached hosted **Sandbox** Checkout. The smoke browser did not get past Stripe’s payment-method selector; the unpaid test sessions were expired. Pro entitlement, quotas, restore on a second invited browser, Portal, and cancellation still need a complete post-beta run. The previous full test checkout was before the beta gate.
- Anonymous `/eve/v1/health` is ready; `/eve/v1/info` returns `401` without credentials. Authenticated Eve remains blocked: the production Vercel environment does not have `RADAR_AGENT_SECRET`, and the checked runtime falls back to a random secret rather than accepting MCP Pro bearer keys.
- The MCP bridge lists all five tools. Production rejects keyless MCP calls, as expected for the private beta. No standing `RADAR_API_KEYS` is configured and Checkout did not issue a Pro key, so authenticated MCP calls and update-feed resume were not verified.

## Evaluator access

1. **Browser:** An operator uses `/admin/sign-in` or sends `POST /api/admin/invites` with `Authorization: Bearer <RADAR_ADMIN_TOKEN>`. Send the generated code to the evaluator privately; never share the operator token. Invites are single-use and expire after 30 days. Browser sessions expire after 7 days. A second browser needs a separate invite, even for Stripe Pro key restore.
2. **MCP / REST updates:** Provision a separate random, high-entropy key of at least 24 characters in the deployment’s comma-separated `RADAR_API_KEYS` and deploy that configuration. Send the evaluator only that operator-provisioned key, privately. Configure their MCP host with `STARTFUND_URL=https://startfund-one.vercel.app` and `STARTFUND_API_KEY`, or send the key as an HTTP bearer credential for `/api/agent/updates`. Provisioned keys grant Pro API limits without billing access. Never share the operator token or a Stripe-backed Pro key; an invited browser can use **Restore Pro** with a Stripe-backed key to access that subscription’s Customer Portal.
3. **Eve protocol:** An operator must set a dedicated, high-entropy `RADAR_AGENT_SECRET` in production and deploy that configuration before testing authenticated Eve. The Eve channel uses HTTP Basic with username `radar` and that secret as the password; do not reuse the beta signing, operator, or MCP key. Keep access private and confirm it works against the protected channel before the demo.

## Operational notes

- Beta signing remains unchanged. Production does not list a dedicated `RADAR_AUTH_SECRET`; it uses the supported `RADAR_USAGE_SECRET` fallback. Switching signing keys invalidates all current beta sessions; individual revocation is not available.
- Free limits include 5 scans and 3 drafts per day; Pro gets 50 scans and 30 drafts. Catalog browsing has no daily quota but is invite- or key-gated. The separate Pro updates quota is 500 requests per UTC day with an 8/minute burst cap.
- The update feed uses the last scanned journal sequence as its cursor. Resume with the returned cursor and keep paging while `hasMore` is true, even when filters or invalid rows produce an empty `events` array. See the [README](README.md#agent-updates-api) for the contract.
- The catalog separates direct open-source programs from startup-dependent programs. Counts describe only tracked eligible rows; credits are not cash. The xAI program evidence has lower confidence because the official pages blocked direct verification. Program-mark artwork licensing does not establish trademark permission.

## Remaining gates for the Eve demo

1. Provision and verify the Eve Basic credential and a standing evaluator MCP key. Verify MCP search, get the first update page, and resume with the returned cursor. Deliver the evaluator credentials privately with a browser invite, keeping `RADAR_AUTH_SECRET` and `RADAR_USAGE_SECRET` unchanged during verification.
2. Verify production Turso journal backfill completeness and append behavior on an actual catalog refresh, without inserting synthetic journal rows into production.
3. Finish the invited Stripe test in an interactive browser: select **Card**, pay with the Stripe test card, verify a scan uses Pro limits, restore in a separately invited browser, then open Portal and cancel. Verify both browsers return to Free. Keep Stripe test-only until explicitly approved for live billing.
