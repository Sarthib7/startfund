# Startfund handoff, 28 December 2026

This replaces the handoff from 27 December. Issue [#220](https://github.com/Sarthib7/startfund/issues/220) has the ranked list of everything that is left. Never put keys or Stripe IDs in this file: the repository is public.

## State

- `main` is deployed on Vercel at https://startfund.ironvale.llc (`53d8162` at the time of this handoff). No pull requests are open.
- `npm test`: 720 pass, 0 fail on `53d8162`. CI also runs `npx tsc --noEmit` and `npm run build`, and both pass.
- Live payments don't work until Stripe has verified the business (#189).
- CSP uses a per-request nonce, so HTML pages now render dynamically.

## Owner steps, in order

1. **Operator page.** Add `ADMIN_EMAILS` (comma-separated) in Vercel production and redeploy. Then sign in and open Profile > Operator, or `/admin/access`. Until then the page asks for `RADAR_ADMIN_TOKEN`.
2. **MCP container.** From the repo root: `railway up --service mcp`. The service builds `Dockerfile.mcp-node`; Node `mcp-server/` is now the only MCP implementation.
3. **Browser runner (#238).** In GitHub, Settings > Environments > data-ingest: add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`. Until then the link export/render/ingest jobs skip. Portfolio render and ingest still run without them.
4. **Stripe verification (#189).** Finish it in the Stripe dashboard. No code change is needed. The app asks Stripe whether charges are on and opens the plan buttons by itself.
5. **Stripe developer mode (#242).** Run `stripe login --project-name startfund-test`, then follow "Developer mode" in [STRIPE_INTEGRATION_TODO.md](STRIPE_INTEGRATION_TODO.md). It needs the `STRIPE_TEST_*` variables and `BILLING_TEST_EMAILS`.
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

Earlier in the redesign: #273 to #292. The 27 December round: #283, #288, #289, #290, #291, #292.

## How the new parts work

- **Profile cookie** (`lib/accounts.ts`). The cookie value is `uuid.mac`, where `mac` is HMAC-SHA256 of `profile:<uuid>` with `BETTER_AUTH_SECRET`. Verification uses a constant-time compare. Unsigned legacy cookies are ignored in every reader.
- **CSP nonce** (`proxy.ts`, `lib/csp.ts`, `app/layout.tsx`). Each HTML request gets a fresh nonce. `script-src` is `'self' 'nonce-…' 'strict-dynamic'`; `style-src` uses the nonce plus `style-src-attr 'unsafe-inline'`; `form-action` is omitted for OAuth consent redirects. HTML pages are dynamic. `/mcp` and `/mcp/` are non-HTML and get no nonce; unknown `/mcp/*` paths return Next's HTML 404 with a nonce CSP. The weekly email preview style carries the request nonce.
- **Browser link checks** (`lib/link-checks.ts`, `lib/link-render-targets.ts`, `lib/link-render-ingest.ts`, `lib/quote-match.ts`, `scripts/export-link-targets.ts`, `scripts/render-pages.ts`, `.github/workflows/render-sources.yml`). `export-links` reads DB with `data-ingest` secrets and writes URLs plus quotes. `render-links` has no secrets and renders in the locked browser container. `ingest-links` has DB secrets. Only a verified non-challenge 200 writes `state='ok'`, updates `quote_state`, clears `needs_browser`, and sets `next_check` +14 days. Failures leave the row unchanged and never write `gone`. A plain 403 or challenge page falls through to the browser; robots.txt refusal and plain 401/429 stop. Export rotates a circular window by UTC day.
- **Safe failure reasons** (`lib/run-details.ts`, `lib/scheduled-crawlers.ts`, `lib/pipeline-runs.ts`). Source issues keep a redacted reason. Group errors return classified kinds or `unknown error`.
- **Curated freshness** (`lib/curated-freshness.ts`). Pure `staleCurated(asOf, 90, inputs)` covers curated programs, government programs, accelerators, program offers and published figures. Date-only values are UTC days; exactly 90 days is fresh. The operator page lists stale or undated entries.
- **Prompt delimiters** (`lib/briefs.ts`, `lib/analysis.ts`). Both opening and closing `listing` and `untrusted_data` tags are escaped case-insensitively before the model sees the data.
- **MCP routing and cron** (`proxy.ts`, `tests/cron-edge.test.ts`). The whole `/mcp` subtree bypasses the beta gate; unknown subpaths reach Next for a 404 instead of a login redirect. Tests cover the proxy edge check in front of every cron route with missing, bogus, unset and valid `CRON_SECRET`, and every `vercel.json` cron path has an exported `GET`.
- **Rust retirement.** `crates/**`, `Cargo.toml`, `Cargo.lock`, `Dockerfile.mcp`, `Dockerfile.crawler`, `.github/workflows/rust.yml`, `scripts/extract-tool-specs.mjs` and their tests are removed. Historical plans and audit records stay. Railway services are not deleted by code.

## Not verified yet

- No real approval or sign-in email has been sent with the new template. Approve one address of your own first.
- Billing has not run against a real Stripe account since #289, neither live nor test.
- The browser link jobs have not run with real database secrets. After the next run, check Links on `/admin` and `pipeline_runs`.
- Feedback alerts by email may still not arrive (#151). The reports themselves are stored and shown on `/admin`.
- #214 still needs the 03:00 UTC Vercel log. Pick the Vercel team before reading it.

## Next work

1. #214: five funding sources are not refreshing. Read the Vercel run log first.
2. #151: feedback team ping silently fails in production.
3. #275: open source standards (contributing guide, security policy, linter, moving internal files).
4. #119: Phase B Hermes funding agent.
5. #120: remaining next-open prediction slice. The freshness helper and admin list shipped in #299.

Owner decisions: #136 was accepted and closed. #217 and #121 were approved for retirement and the code shipped in #297; Railway service deletion is the only remaining step.

## Working notes

- One test file: `npx tsx --import ./scripts/test-env.mjs --test tests/<file>.test.ts`
- Vercel Hobby allows two cron jobs and both are used, so new scheduled work joins `runFullPipeline`. Tests that call it must stub every group.
- Changing an MCP tool means changing `scripts/mcp-protocol.mjs` and its copy in `mcp-server/`. CI fails if they differ.
- `mcp.startfund.ironvale.llc` is optional. Clients use `https://startfund.ironvale.llc/mcp`.
- The Stripe CLI on this machine is logged in to the live account. Don't use `--live` for tests.
- The link browser render job refuses to start if `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` is set. Never add database secrets to `render-links`.
