# Startfund handoff

## Current production

- [Startfund](https://startfund.ironvale.llc/) and [the Vercel alias](https://startfund-one.vercel.app/) serve `main` at `cc442e9` (PR #14, `devin/release-integration`). Vercel redeployment `dpl_61XCsKWy7iaCf2Xx4rUeQCA7361y` is `READY` with the evaluator credentials. Release checks reported 3 passed, 0 failed. Local Node 24 verification reported 91 passing tests and a successful production build, including the Eve server build and Next.js type checking.
- The public root is a waitlist; the radar lives at `/app`. Anonymous users can reach `/login`, the public waitlist endpoint, `/s/` reports and their images, the Stripe webhook, and Eve health. Radar, catalog, pricing, and browser access to admin are private. `/admin/sign-in` is the public operator shell; its data and actions still require the operator token. No Vercel SSO or password protection was configured when checked; the application enforces the beta gate.
- PRs #8 (updates), #9 (brand), #11 (Innovate UK dates), #12 (open-source programs), #13 (CI), and #14 (integration) are merged. Stacked PR #10 is closed; its invite branch tip is on `main`. All six integration branch tips are on `main`. PR #2 squash-merged the government grants/tenders branch with an identical tree; its non-ancestor commit count does not indicate missing work.
- The integration retained both the Folio Turn brand and catalog source rows, and both the auth and update quotas. The old Vercel beta failure on `d4a3b5f` was `TS2345` and `TS2339` in `tests/beta-auth.test.ts`; `33f2efc` corrected the test/API mismatch. The current release does not reproduce that build failure.

## Production evidence

- A production operator minted a one-time invite (`201`); browser sign-in reached `/app`, and scanning `https://rillet.com` returned 9 ranked matches with a top fit of 77/100. The authenticated catalog rendered with 60 listings. The [public Rillet report](https://startfund-one.vercel.app/s/twRs-VVV4hnnf9r2BckAuXMPZjq0rzIG) and its advertised 1200 × 630 PNG Open Graph image returned `200` without cookies.
- Production Turso has a populated `signal_events` table. Local SQLite tests cover backfill and triggers; the read-only production schema check does not prove completeness of the backfill or verify new trigger writes.
- The invited Stripe **Sandbox** checkout completed on the branded production host. Pro became active, a one-time key restored Pro in a separately invited browser, and Turso recorded a restored-browser scan under Pro. Canceling in Customer Portal returned both browsers to Free in the billing API and revoked the test key. Stripe had no pending webhook deliveries for Checkout completion or cancellation. If Pricing loads before the cancellation webhook, it can show the old plan until reloaded.
- The deployed Vercel alias sent an invited Checkout browser to the branded host on return, where its host-only beta cookie was absent. The branch fixes Checkout and Portal redirects to preserve the validated browser origin. Until that fix is deployed, start and finish billing on the branded host.
- A production-only `RADAR_AGENT_SECRET` authenticated Eve Basic and created a session. The operator-only inspection route `/eve/v1/info` returned `403`, as expected. Authenticated production turns reached Vercel AI Gateway but failed on its payment-method requirement, before any funding tool ran.
- The production-only `RADAR_API_KEYS` evaluator key authenticated MCP search and updates. The feed resumed across MCP and REST from cursors `0 → 1 → 2 → 3` with three distinct events. All five tools are listed; keyless production calls are rejected.

## Evaluator access

1. **Browser:** An operator uses `/admin/sign-in` or sends `POST /api/admin/invites` with `Authorization: Bearer <RADAR_ADMIN_TOKEN>`. Send the generated code to the evaluator privately; never share the operator token. Invites are single-use and expire after 30 days. Browser sessions expire after 7 days. A second browser needs a separate invite, even for Stripe Pro key restore.
2. **MCP / REST updates:** Provision a separate random, high-entropy key of at least 24 characters in the deployment’s comma-separated `RADAR_API_KEYS` and deploy that configuration. Send the evaluator only that operator-provisioned key, privately. Configure their MCP host with `STARTFUND_URL=https://startfund-one.vercel.app` and `STARTFUND_API_KEY`, or send the key as an HTTP bearer credential for `/api/agent/updates`. Provisioned keys grant Pro API limits without billing access. Never share the operator token or a Stripe-backed Pro key; an invited browser can use **Restore Pro** with a Stripe-backed key to access that subscription’s Customer Portal.
3. **Eve protocol:** Use HTTP Basic with username `radar` and the dedicated `RADAR_AGENT_SECRET` as the password. Do not reuse the beta signing, operator, or MCP key. Keep access private; test against the protected session endpoint, not the separate inspection route.

## Operational notes

- Beta signing remains unchanged. Production does not list a dedicated `RADAR_AUTH_SECRET`; it uses the supported `RADAR_USAGE_SECRET` fallback. Switching signing keys invalidates all current beta sessions; individual revocation is not available.
- Free limits include 5 scans and 3 drafts per day; Pro gets 50 scans and 30 drafts. Catalog browsing has no daily quota but is invite- or key-gated. The separate Pro updates quota is 500 requests per UTC day with an 8/minute burst cap.
- The update feed uses the last scanned journal sequence as its cursor. Resume with the returned cursor and keep paging while `hasMore` is true, even when filters or invalid rows produce an empty `events` array. See the [README](README.md#agent-updates-api) for the contract.
- The catalog separates direct open-source programs from startup-dependent programs. Counts describe only tracked eligible rows; credits are not cash. The xAI program evidence has lower confidence because the official pages blocked direct verification. Program-mark artwork licensing does not establish trademark permission.

## Remaining gates for the Eve demo

1. Provision `ANTHROPIC_API_KEY` as a sensitive, server-only production setting before deploying the direct Claude Haiku 5.5 configuration; it does not fall back to Gateway. Then verify an authenticated turn that calls a funding tool and cites its official source. Deliver the evaluator credentials privately with a browser invite; never share the provider key. Keep `RADAR_AUTH_SECRET` and `RADAR_USAGE_SECRET` unchanged.
2. Verify production Turso journal backfill completeness and append behavior on an actual catalog refresh, without inserting synthetic journal rows into production.
3. After the billing origin fix deploys, verify Checkout and Portal return to the original invited host on the Vercel alias. Keep Stripe test-only until explicitly approved for live billing.
