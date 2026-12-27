# Startfund handoff

> 2026-12-07: This file is historical. Use `HANDOFF-NEXT.md` for current program state.

## Current deployment

These facts come from `origin/main` at `52cedae`. They describe the routes the app serves. They do not prove what is live. Confirm production state with the deployment, not with this file.

- Public MCP entrypoint: `https://startfund.ironvale.llc/mcp`. `app/.well-known/_lib/discovery.ts:8` exports the value, and `app/mcp/route.ts` is the gateway. The gateway forwards to `MCP_UPSTREAM_URL`, which defaults to `https://mcp-production-e2dfd411.up.railway.app/mcp`.
- Skill documents: `https://startfund.ironvale.llc/SKILL.md` and `https://startfund.ironvale.llc/SKILLS.md`. Both routes serve the same bytes from `app/.well-known/_lib/skill.ts`.
- Discovery documents: `/.well-known/mcp/server-card.json`, `/.well-known/api-catalog`, `/.well-known/agent-skills/index.json`, `/.well-known/agent-skills/startfund-funding-report/SKILL.md`, and `/.well-known/ai-catalog.json`. The server card, API catalog, and AI catalog read the shared constants in `app/.well-known/_lib/discovery.ts`.
- OAuth issuer path: `<app origin>/api/auth`. The Better Auth handler is `app/api/auth/[...all]/route.ts`, and `lib/accounts.ts:55-57` sets the base URL.
- Operator console: `/admin/sign-in` and `/admin/access` are public shells that still require the operator token, or since 27 December 2026 a signed-in account in `ADMIN_EMAILS`. `proxy.ts:54` keeps both out of the beta gate.

## Current production

The app uses Turso when its credentials are set, without requiring Vercel system variables. Set `RADAR_DB_LOCAL=1` for local app and smoke runs with inherited Turso credentials to force SQLite (`RADAR_DB_PATH`). Tests reject non-local database URLs. Do not point test clients directly at Turso. For deliberate production operator runs, inject the deployment's Turso credentials and pass `--production`: `npx tsx scripts/funding-deployments.ts --production 2026-09-30` or `npm run funding:vectors -- index-wasm --production`.

- The live deployment commit is not tracked in this file. The last deployment recorded here served `main` at `cc442e9` (PR #14, `devin/release-integration`). Production has been deployed many times since (REPORTED), so that record is stale. Confirm the live commit with the deployment. The Vercel redeployment `dpl_61XCsKWy7iaCf2Xx4rUeQCA7361y` and its release checks belong to that older record. `npx tsc --noEmit` exits 0 and `npm test` reports 269 pass, 0 fail (VERIFIED 2026-12-02). The task baseline was 254 passing; the earlier 91-test figure is stale.
- The public root is the landing page with a waitlist; the radar lives at `/app`. Anonymous users can reach `/login`, the public waitlist endpoint, `/mcp`, `/SKILL.md`, `/SKILLS.md`, `/s/` reports and their images, the Stripe webhook, and Eve health (`proxy.ts:43`, `proxy.ts:54`). Radar, catalog, pricing, and browser access to admin are private. `/admin/sign-in` and `/admin/access` are public operator shells; their data and actions still require the operator token. The application enforces the beta gate. No Vercel SSO or password protection was configured when checked.
- PRs #8 (updates), #9 (brand), #11 (Innovate UK dates), #12 (open-source programs), #13 (CI), and #14 (integration) are merged. Stacked PR #10 is closed; its invite branch tip is on `main`. All six integration branch tips are on `main`. PR #2 squash-merged the government grants/tenders branch with an identical tree; its non-ancestor commit count does not indicate missing work.
- The integration retained both the Folio Turn brand and catalog source rows, and both the auth and update quotas. The old Vercel beta failure on `d4a3b5f` was `TS2345` and `TS2339` in `tests/beta-auth.test.ts`; `33f2efc` corrected the test/API mismatch. The current release does not reproduce that build failure.

## Production evidence

- A production operator minted a one-time invite (`201`); browser sign-in reached `/app`, and scanning `https://rillet.com` returned 9 ranked matches with a top fit of 77/100. The authenticated catalog rendered with 60 listings. The [public Rillet report](https://startfund-one.vercel.app/s/twRs-VVV4hnnf9r2BckAuXMPZjq0rzIG) and its advertised 1200 × 630 PNG Open Graph image returned `200` without cookies.
- Production Turso has a populated `signal_events` table. Local SQLite tests cover backfill and triggers; the read-only production schema check does not prove completeness of the backfill or verify new trigger writes.
- The invited Stripe **Sandbox** checkout completed on the branded production host. Pro became active, a one-time key restored Pro in a separately invited browser, and Turso recorded a restored-browser scan under Pro. Canceling in Customer Portal returned both browsers to Free in the billing API and revoked the test key. Stripe had no pending webhook deliveries for Checkout completion or cancellation. If Pricing loads before the cancellation webhook, it can show the old plan until reloaded.
- The deployed Vercel alias sent an invited Checkout browser to the branded host on return, where its host-only beta cookie was absent. The branch fixes Checkout and Portal redirects to preserve the validated browser origin. Until that fix is deployed, start and finish billing on the branded host.
- A production-only `RADAR_AGENT_SECRET` authenticated Eve Basic and created a session. The operator-only inspection route `/eve/v1/info` returned `403`, as expected. Authenticated production turns reached Vercel AI Gateway but failed on its payment-method requirement, before any funding tool ran.
- The production-only `RADAR_API_KEYS` evaluator key authenticated MCP search and updates. The feed resumed across MCP and REST from cursors `0 → 1 → 2 → 3` with three distinct events. The server advertises six tools (`scripts/mcp-protocol.mjs:13-19`); the earlier text said five. Keyless production calls are rejected.
- On 2026-12-02 the live origin served `/SKILL.md` and `/SKILLS.md` with HTTP 200, and the served skill document lists the six tools (VERIFIED with an HTTP fetch). No commit hash was checked.

## Evaluator access

1. **Browser:** An operator uses `/admin/sign-in` or `/admin/access`, or sends `POST /api/admin/invites` with `Authorization: Bearer <RADAR_ADMIN_TOKEN>`. Send the generated code to the evaluator privately; never share the operator token. Invites are single-use and expire after 30 days. Browser sessions expire after 7 days. A second browser needs a separate invite, even for Stripe Pro key restore.
2. **MCP / REST updates:** Provision a separate random, high-entropy key of at least 24 characters in the deployment’s comma-separated `RADAR_API_KEYS` and deploy that configuration. Send the evaluator only that operator-provisioned key, privately. For a stdio MCP host, set `STARTFUND_URL=https://startfund.ironvale.llc` and `STARTFUND_API_KEY`. For a remote MCP client, point it at `https://startfund.ironvale.llc/mcp` and use OAuth; that path needs no shared key. The key also works as an HTTP bearer credential for `/api/agent/updates`. Provisioned keys grant Pro API limits without billing access. Never share the operator token or a Stripe-backed Pro key; an invited browser can use **Restore Pro** with a Stripe-backed key to access that subscription’s Customer Portal.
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
