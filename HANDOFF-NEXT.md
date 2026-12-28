# Startfund handoff, 28 December 2026

This replaces the handoff from 27 December. Issue [#220](https://github.com/Sarthib7/startfund/issues/220) has the ranked list of everything that is left. Never put keys or Stripe IDs in this file: the repository is public.

## State

- `main` is `8b6cae1` (docs in #309), deployed on Vercel at https://startfund.ironvale.llc. Production status is Ready. #305, #306, #307 and #309 are merged; no pull requests are open.
- CI runs `npm test`, `npx tsc --noEmit` and `npm run build`. Read the latest CI run on `main` instead of quoting a test count here.
- Live Stripe billing is working. Business verification is complete (#189 closed), and the live account is live mode with `charges_enabled=true` and `payouts_enabled=true`. Live products, prices, webhook and customer portal configuration exist.
- A real production charge and refund were verified end to end: new account registration and sign-in email, live Pro $9 checkout, receipt email, customer portal, cancellation, $9 refund and refund email; the account returned to Free. Production has `BILLING_TEST_EMAILS` removed, so test mode is off.
- Legal pages are live at `/terms`, `/privacy` and `/refund-policy`, with footer links and pricing/checkout consent links (#305, header CSS fix in #306). The legal wording still needs counsel review.
- Cron audit (2026-12-28): the Vercel crawl cron ran at 03:35 UTC (runId 5). EU Funding & Tenders ok (35 found, 2 changed), Techstars cohorts ok (7 found), Techstars newsroom discovery ok (3); all active sources refreshed. Evidence is 2,114 observations (2,004 added, 110 changed).
- The GitHub Actions `render-sources` workflow still has no scheduled run. A manual run [52249994653](https://github.com/Sarthib7/startfund/actions/runs/52249994653) succeeded for all jobs: `export-links` exported 1 target, `render-links` hit a robots.txt refusal, and `ingest-links` checked 0 rows (expected). The `data-ingest` secrets are set, and the workflow includes `export-links`, `render-links` and `ingest-links`.
- #151 is closed: the feedback team alert email was verified in production.
- GitHub security settings: private vulnerability reporting, secret scanning with push protection, and CodeQL default setup are on. Validity checks, non-provider patterns, and GitHub Code Quality need an organization-owned repo or paid plan and are not available here. Dependabot alerts are off by choice. CodeQL fixes shipped in #302; community docs shipped in #303. Never put keys or Stripe IDs in this file anyway.
- CSP uses a per-request nonce, so HTML pages render dynamically.

## Open issues

- #308: funding briefs are failing because the AI provider credits are exhausted, and the journal misreports the run as healthy. Restore AI provider credits and fix the failure reporting so a failed brief run is not logged as healthy.
- #238: GitHub Actions `render-sources` schedule still has no scheduled run; a manual run verified all jobs.
- #189, #214 and #242 are closed.

## Owner steps, in order

1. **Operator page.** `ADMIN_EMAILS` (comma-separated) is set in Vercel production for the work email; confirm it is still correct there. Then sign in and open Profile > Operator, or `/admin/access`, to confirm the page loads. Until `ADMIN_EMAILS` is set, the page asks for `RADAR_ADMIN_TOKEN`.
2. **MCP container.** From the repo root: `railway up --service mcp` if the service is not already current. The service builds `Dockerfile.mcp-node`; Node `mcp-server/` is now the only MCP implementation.
3. **Stripe.** Live payments are verified and working; no code change is needed. The sandbox key used during setup has been rotated and is expired, and test mode is off. Keep `BILLING_TEST_EMAILS` unset in production unless deliberately rehearsing test mode. See [STRIPE_INTEGRATION_TODO.md](STRIPE_INTEGRATION_TODO.md) for the live status and test-mode wiring.
4. **Legal review.** Have counsel review the wording on `/terms`, `/privacy` and `/refund-policy`. If legal URLs or paths change, update the customer portal legal URLs too.
5. **AI provider credits (#308).** Restore AI provider credits and fix brief failure reporting so the journal does not report healthy when briefs fail.
6. **Optional: x402.** One-off paid reports stay off until a payout address is set. See [docs/x402.md](docs/x402.md).
7. **Optional: Railway cleanup.** Delete the old `crawler` and `mcp-rust` services. The code for both was removed in #297. Keep `mcp`.

## What shipped in this round

| PR | What changed |
| --- | --- |
| #293 | `startfund-profile` cookie is signed; unsigned or tampered cookies are rejected; production fails closed without `BETTER_AUTH_SECRET` |
| #294 | Safe crawl failure reasons in the journal and console; group errors no longer leak raw messages |
| #295 | Prompt delimiters are escaped case-insensitively in briefs and analysis |
| #296 | Browser runner for `link_checks.needs_browser=1`: export/render/ingest jobs, plain-403 fallthrough, daily queue rotation, isolated link jobs |
| #297 | Rust MCP server and old Rust crawler retired; Node `mcp-server/` stays |
| #298 | Nonce-based CSP per HTML request; static CSP removed; no script `unsafe-inline` or `unsafe-eval` |
| #299 | Curated freshness helper and admin stale list (90-day boundary, missing/invalid dates) |
| #300 | Unknown `/mcp/*` subpaths return HTML 404 with nonce CSP instead of login redirect; cron edge/route auth tests; `vercel.json` cron GET test |
| #302 | CodeQL fixes for email/quote entity decoding, script/style tag handling, JSON-LD comment cleanup, and test assertions |
| #303 | Open source community docs: CONTRIBUTING.md, SECURITY.md, CODE_OF_CONDUCT.md, and README links |
| #305 | Legal pages `/terms`, `/privacy`, `/refund-policy`, footer links, and pricing consent links |
| #306 | Legal document header CSS fix |
| #307 | Confetti and thank-you dialog on confirmed subscription success |

Earlier in the redesign: #273 to #292. The 27 December round: #283, #288, #289, #290, #291, #292.

## How the new parts work

- **Profile cookie** (`lib/accounts.ts`). The cookie value is `uuid.mac`, where `mac` is HMAC-SHA256 of `profile:<uuid>` with `BETTER_AUTH_SECRET`. Verification uses a constant-time compare. Unsigned legacy cookies are ignored in every reader.
- **CSP nonce** (`proxy.ts`, `lib/csp.ts`, `app/layout.tsx`). Each HTML request gets a fresh nonce. `script-src` is `'self' 'nonce-…' 'strict-dynamic'`; `style-src` uses the nonce plus `style-src-attr 'unsafe-inline'`; `form-action` is omitted for OAuth consent redirects. HTML pages are dynamic. `/mcp` and `/mcp/` are non-HTML and get no nonce; unknown `/mcp/*` paths return Next's HTML 404 with a nonce CSP. The weekly email preview style carries the request nonce.
- **Browser link checks** (`lib/link-checks.ts`, `lib/link-render-targets.ts`, `lib/link-render-ingest.ts`, `lib/quote-match.ts`, `scripts/export-link-targets.ts`, `scripts/render-pages.ts`, `.github/workflows/render-sources.yml`). `export-links` reads DB with `data-ingest` secrets and writes URLs plus quotes. `render-links` has no secrets and renders in the locked browser container. `ingest-links` has DB secrets. Only a verified non-challenge 200 writes `state='ok'`, updates `quote_state`, clears `needs_browser`, and sets `next_check` +14 days. Failures leave the row unchanged and never write `gone`. A plain 403 or challenge page falls through to the browser; robots.txt refusal and plain 401/429 stop. Export rotates a circular window by UTC day.
- **Safe failure reasons** (`lib/run-details.ts`, `lib/scheduled-crawlers.ts`, `lib/pipeline-runs.ts`). Source issues keep a redacted reason. Group errors return classified kinds or `unknown error`.
- **Curated freshness** (`lib/curated-freshness.ts`). Pure `staleCurated(asOf, 90, inputs)` covers curated programs, government programs, accelerators, program offers and published figures. Date-only values are UTC days; exactly 90 days is fresh. The operator page lists stale or undated entries.
- **Prompt delimiters** (`lib/briefs.ts`, `lib/analysis.ts`). Both opening and closing `listing` and `untrusted_data` tags are escaped case-insensitively before the model sees the data.
- **MCP routing and cron** (`proxy.ts`, `tests/cron-edge.test.ts`). The whole `/mcp` subtree bypasses the beta gate; unknown subpaths reach Next for a 404 instead of a login redirect. Tests cover the proxy edge check in front of every cron route with missing, bogus, unset and valid `CRON_SECRET`, and every `vercel.json` cron path has an exported `GET`.
- **Legal pages** (`app/(legal)/`, `app/legal-links.tsx`, `app/pricing/billing-controls.tsx`). `/terms`, `/privacy` and `/refund-policy` are public pages linked from the workspace footer, landing footer and legal subnav. Pricing and checkout consent copy links to Terms of Service and Refund Policy. The customer portal configuration has the matching legal URLs set.
- **Subscription success celebration** (`app/pricing/`, `#307`). A confirmed subscription success shows confetti and a thank-you dialog; it does not grant the plan on the return page, which still waits for the signed webhook.
- **Rust retirement.** `crates/**`, `Cargo.toml`, `Cargo.lock`, `Dockerfile.mcp`, `Dockerfile.crawler`, `.github/workflows/rust.yml`, `scripts/extract-tool-specs.mjs` and their tests are removed. Historical plans and audit records stay. Railway services are not deleted by code.

## Not verified yet

- Sign-in link email delivered and was used for the live-flow test account; a separate approval email flow has not been exercised yet.
- Browser link jobs have real database secrets (#238). A manual `render-sources` run succeeded for all jobs, but the scheduled run has still not fired, so the scheduled trigger is unverified. After the first scheduled run, check Links on `/admin` and `pipeline_runs`.
- Feedback team alerts by email were verified in production and #151 is closed.
- Funding briefs are failing until AI provider credits are restored, and the journal currently misreports the failure as healthy (#308).

## Next work

1. #308: restore AI provider credits and fix brief failure reporting in the journal.
2. #238: verify the scheduled `render-sources` workflow trigger.
3. #275: remaining open source standards work (linter config and moving internal files); the contributing guide and security policy are done.
4. #119: Phase B Hermes funding agent.
5. #120: remaining next-open prediction slice. The freshness helper and admin list shipped in #299.
6. Legal wording review by counsel.

Owner decisions: #136 was accepted and closed. #217 and #121 were approved for retirement and the code shipped in #297; Railway service deletion is the only remaining step. #189, #214 and #242 are closed.

## Working notes

- One test file: `npx tsx --import ./scripts/test-env.mjs --test tests/<file>.test.ts`
- Vercel Hobby allows two cron jobs and both are used, so new scheduled work joins `runFullPipeline`. Tests that call it must stub every group.
- Vercel Hobby only keeps runtime logs for a short window (30 minutes), so read a cron run's log right after it fires. Missing logs are not evidence that the job did not run; check `pipeline_runs` instead.
- Changing an MCP tool means changing `scripts/mcp-protocol.mjs` and its copy in `mcp-server/`. CI fails if they differ.
- `mcp.startfund.ironvale.llc` is optional. Clients use `https://startfund.ironvale.llc/mcp`.
- Production is Stripe live mode. Check `stripe whoami` before using the Stripe CLI; do not use `--live` for tests. The sandbox key used during setup has been rotated and is expired, and test mode is off in production.
- Test mode is off in production because `BILLING_TEST_EMAILS` is unset. To rehearse in a live deployment, set the `STRIPE_TEST_*` variables and list only the verified test accounts in `BILLING_TEST_EMAILS`; remove `BILLING_TEST_EMAILS` again when finished.
- The link browser render job refuses to start if `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` is set. Never add database secrets to `render-links`.
