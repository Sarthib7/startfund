# Startfund architecture

Living architecture file. Records implemented architecture only, with `path:line` citations. Proposed/unbuilt designs live in `docs/superpowers/plans/`, not here.

Last updated: 2026-12-28 (security hardening V10–V19; auth fail-closed, billing metering, report escaping, container/DB hardening).

## Overview

Startfund is a source-backed startup-funding catalog + Funding Radar + MCP server. Three planes:

- **Data plane** — crawls funding sources, stores opportunities/funders/signals in Turso (libSQL). It refreshes on a schedule only; opening a page never starts a crawl.
- **App plane** — Next.js 16 app (Vercel): catalog/radar UI, accounts, billing, the public MCP gateway, the funding REST API.
- **Agent plane** — a pluggable-key model client for drafts/analysis, plus a standalone cron runner for the pipeline jobs. (A full "Hermes" funding agent is planned, not built — see `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md`.)

## Data plane

### The database is the meeting point
Runners collect, check and store. The app, the API and MCP only read what is stored.

```
official APIs and feeds --+
plain HTML pages ---------+-> runners -> evidence_observations -> funder_money -> funder_money_summary -> app, API, MCP
pages that need a browser-+   (daily,    (every record, kept      (one row per    (ready-made totals)    (read only)
                               capped)    with its source)         award)
```

Listings follow the same idea through `sources` and `opportunities`: `sourceRows` writes them on a schedule and `storedSourceRows` reads them (`lib/store.ts`).

Rules for money data:
1. Every number keeps its source link and date.
2. Announced and awarded money are never added together.
3. Currencies are never mixed in one total.
4. No record means "No public record found", never zero.
5. A round total isn't what one investor paid.
6. Every run has a page and request limit and continues where the last one stopped.

Three actions still work live, on what the user typed: reading their own website, writing a draft and the AI analysis.

### Stores (`lib/database.ts`)
Schema is created inline (no migration files), `CREATE TABLE IF NOT EXISTS`. Connection picks remote Turso vs local SQLite via `lib/database-target.mjs` + `TURSO_DATABASE_URL` (`lib/database.ts` `open()`).

| Table | Role | Cite |
| --- | --- | --- |
| `sources (name, scanned, data)` | per-source catalog cache; `data` is one JSON blob of that source's whole list | `lib/database.ts:26` |
| `opportunities (id, source, program_id, data)` | flattened live copy; wiped + reinserted per source each refresh | `lib/database.ts:33`, `lib/store.ts:62-66` |
| `opportunity_archive (id, source, ..., closeReason)` | delisted/expired opportunities retained (not deleted) | `lib/database.ts:33-34`, `lib/archive.ts` |
| `funders (id, kind, name, status, ...)` | tracked VC/accelerator/grant directory; status-flipped, never deleted | `lib/database.ts:48`, `lib/funders.ts` |
| `signals` + `signal_events` | append-only change journal (trigger-maintained) | `lib/database.ts:35-46` |
| `raw_snapshots` | fetched bodies up to 2 MB, 14-day retention per source; the newest one of a page serves conditional requests | `lib/snapshots.ts` |
| `crawler_state`, `crawler_hosts` | watermark scheduler + per-origin leases/429 backoff | `lib/scheduled-crawlers.ts:23-27` |
| `opportunity_suggestions` | discovery review queue (pending/approved/rejected) | `lib/database.ts:64`, `lib/suggestions.ts` |
| `funding_briefs (id, source, programId, title, brief, model, createdAt)` | per-opportunity generated briefs, draft-only; PK `(id,source)` | `lib/database.ts`, `lib/briefs.ts` |
| `funder_money`, `funder_money_summary` | announced and awarded money per funder: one row per award, and totals per class, basis, currency and source, split by sector and country; both rebuilt from `evidence_observations` (only funders whose digest in `funder_money_state` changed are written) and read through `funderMoney()`. Sector names come from the source's codes through the tables in `lib/award-sectors.ts`; `tag_basis` says whether the source named the sector (`source`) or a table did (`rule`) | `lib/funder-money-schema.ts`, `lib/funder-money.ts`, `lib/award-sectors.ts` |
| `funder_facts` | what a funder says about itself: standard deal, companies backed, assets under management, prizes. One row per hand-checked figure with its exact words, date and official page; rebuilt from `evidence_observations` and read through `funderFacts()`. Never a total of money given, and never added to `funder_money`. `funder_fact_countries` holds the ISO countries of a figure whose terms differ by place; `funderOffers()` returns the deals and first cheques with them | `lib/funder-money-schema.ts`, `lib/funder-facts.ts`, `lib/published-figures.ts` |

### Refresh path (`lib/store.ts:54-92`, `sourceRows`)
On schedule: fetch+parse the source (`observeSource`), read `priorRows`, then in ONE atomic `store.batch(writes)`:
1. `reopenStatements` — un-archive items that returned and are no longer Closed (`lib/archive.ts`, `lib/store.ts:64-70`).
2. `archiveStatements` — archive dropped (`delisted`) / now-Closed (`expired`) items (`lib/archive.ts`).
3. `DELETE FROM opportunities WHERE source=?` + reinsert current rows.
4. Signals for new listings and moved deadlines (`Newly observed` / `Deadline changed`), compared with the stored `sources` blob inside the batch + `sources` blob rewrite.

Steps 3 and 4 are one statement per table, whatever the number of listings. Every listing is rewritten daily because `fetchedAt` is shown as "last checked".

A returning item is re-signalled by step 4; the archive row deletion durably records the reopen. No separate event type (keeps the MCP `get_funding_updates` contract unchanged). `listingStatus` derives Open/Rolling/Late/Forthcoming/Closed at read time (`lib/domain.ts:191-196`); Closed is hidden from catalog/radar (`lib/store.ts:229`, `lib/domain.ts:219`).

Listings carry `offers` (`lib/offers.ts`): what one company can get, with the quote and link it comes from. Hand-read program amounts live in `lib/program-offers.ts`, and a listing of an organisation in the funder directory uses that funder's figures. From feeds, only EU topics for a single applicant get one (`euOffer` in `lib/sources.ts`), because other EU amounts are for a project shared by several partners. Whether a hand-listed grant is open is also checked by hand (`intake` in `lib/government-programs.ts`, and `lib/programs.ts`). `recentlyChecked()` stops calling it open 90 days after `verifiedAt`, so an old check never passes for a current one.

### Jobs (`lib/scheduled-crawlers.ts`, `lib/funders.ts`, `lib/store.ts`)
Pure TypeScript data jobs (no LLM): `runScheduledCrawlers` (`:123`), `runKnownFundingCrawlers` (`:107`), `runFundingOutcomes` (`:144`), `runFundingDiscovery` (`:148`), `syncFunders` (`lib/funders.ts:740`), `catalog` (`lib/store.ts:212`). Each source is gated by `crawler_state.next_run` (20 h, because the daily cron starts anywhere within its hour), so repeat/concurrent runs are idempotent and cheap.

### Scheduling (one Vercel cron; no Eve)
- **Vercel cron** `vercel.json`: `GET /api/cron/crawl-funding` @ 03:00 UTC → `runFullPipeline()`, which runs six job groups concurrently via `Promise.allSettled` so one failure never aborts the rest (`lib/scheduled-crawlers.ts`): **crawl** (`runScheduledCrawlers`), **funder-scan** (`syncFunders` + `runKnownFundingCrawlers` + `runFundingOutcomes` + `runInvestorPortfolios` + `runPublishedFigures` + `runFundFilings`), **discovery** (`runFundingDiscovery`; a source whose host another crawl of the run holds is asked once more after 15 s), **briefs** (`runFundingBriefs`, model-backed), **awards** (`importAwardBatch` in `lib/funding-deployments.ts`: at most 2 USAspending requests and 100 awards per day, position kept in `crawler_state`), **links** (`runLinkChecks` in `lib/link-checks.ts`: up to 40 due links a day, reported ones first; a link that is gone on two different days is hidden from matches and Browse until it works again; also notes whether a quoted amount is still on the page). A group gets 240 s at most, so a hanging source can't use up the function's 300 s; `syncFunders` stops after 90 s and goes on with the oldest checks the next day. After they settle, **money** (`rebuildFunderMoney`, stored evidence only, 30 s budget) runs and is journalled as the seventh group. Trust boundary: `Authorization: Bearer <CRON_SECRET>` compared via `sameSecret` (constant-time, length-safe), 401 otherwise. The Vercel Hobby plan allows 2 crons, so all pipeline jobs fold into this one route (`/api/cron/premium-delivery` @ 14:00 UTC is the second).
- **Run journal** `pipeline_runs`, read by `GET /api/pipeline` and the alerts page: one row per run, and per group `ok`, `ms`, `error` (it threw), `issues` (sources that failed) and `sources` (`lib/run-details.ts`): every source with its status, `ms`, rows `found`, `new` and `changed`, and a short `reason` from `safeReason`. `unfinished` means the source hadn't come back when the row was written. Reasons never quote a page or the database. Older rows have no `sources`.
- **Standalone runner** `scripts/agent-runner.ts` (`--job funder-scan|discovery|outcomes|crawl|all`, containerized by `Dockerfile.agent`; `all` calls `runFullPipeline()`) is kept as an ad-hoc/ops tool; it is not deployed — the fold above supersedes it.
- **Investor portfolios** `lib/investor-portfolios.ts` (part of funder-scan): at most 2 pages per run from a16z, Antler, SOSV and Sequoia, stored through `portfolioWrites` like the browser-only pages below. SOSV continues at its next page the next day (`crawler_state.watermark`); a site that refuses rests for 7 days. These pages state no amounts, so none are stored.
- **Published figures** `lib/published-figures.ts` (part of funder-scan): a person opens the official page, copies the exact words and adds one entry; the run only stores the list and makes no request. To change a figure, edit its entry and `checked` date; a removed entry leaves the page, its evidence stays.
- **Fund sizes** `lib/fund-filings.ts` (part of funder-scan): SEC Form D filings of the hand-reviewed funds in `fundEntities`, at most 15 requests and 10 funds per day, so each fund is read about weekly; the first fill takes about 10 days, accelerators first. The position and the newest filing seen per fund are kept in `crawler_state.watermark`. Stored as `announced` money with basis `fund_size`: raised by the fund, never money invested. A later filing of a fund replaces the earlier one. Needs an email address in `RADAR_SOURCE_CONTACT`; without one nothing is requested. No names of people are stored.
- **Browser-only pages** `.github/workflows/render-sources.yml` @ 04:40 UTC → `scripts/render-pages.ts`: `render` reads up to 5 pages from `lib/render-targets.ts` in a locked-down container (`RENDER_ENGINE`: chromium | blood | obscura) without secrets; a separate `ingest` job validates the artifact and writes `evidence_observations`.

## Agent plane (model path)

`lib/model.ts` — provider-agnostic model client on the `ai` SDK v7. `resolveModel()` / `isModelConfigured()` select a provider from `RADAR_MODEL_PROVIDER` ∈ {openai, anthropic, groq, google} + the matching `*_API_KEY` (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`), model id from `RADAR_MODEL_NAME` else a per-provider default; returns `null` when unconfigured. `generateStructured<T>({schema, prompt, system?, model?, signal?})` wraps `generateText({output: Output.object({schema})})` (the v7 sanctioned structured-output path; `generateObject` is runtime-deprecated in `ai@7.0.181`) and throws when unresolved. `RADAR_MODEL_BASE_URL` (optional) routes the openai provider through `.chat()` to any OpenAI-compatible endpoint, so an OpenAI→DeepSeek swap is env-only; `safeModelBaseURL` requires https and rejects private/loopback hosts unless `RADAR_MODEL_ALLOW_PRIVATE_BASE_URL=1`.

Callers (both fall back gracefully when unconfigured):
- `lib/outreach.ts:generateOutreach` — draft generation; preserves the `template()` fallback, memo cache, concurrency caps (`active>=2`/`runs>=10`/`used>=2`), email-stripped payload, zod schema, 25s timeout, `RADAR_AGENT_SECRET` gate; injectable `generate` seam for tests.
- `lib/analysis.ts:generate` / `handleAnalysis` — scan analysis; `{summary, priorities}` schema, trust checks, allowance/refund + `withUsage`; 503 gate keyed off `isModelConfigured()`.
- `lib/briefs.ts:runFundingBriefs` — nightly brief generation (the **briefs** cron group): selects up to 5 applying-status opportunities per run (hardcoded default at `lib/briefs.ts:49`, dep-injectable via `BriefDeps.limit`; there is no env knob) without a brief, generates `{summary, whyRelevant, nextAction, deadlineNote}` with a length-bounded zod schema; crawled text enters the prompt clipped and wrapped in `<listing>` delimiters with an untrusted-data system rule (pen-test hardening); per-item failures never abort the group; results stored draft-only in `funding_briefs`. Read surface: `GET /api/briefs` (`accountOnly`) → `shapeBriefs`; rendered by `app/briefs-panel.tsx` as escaped JSX text with https-guarded server-side links and an "auto-generated — verify at source" label.

Async/trust boundaries: model calls are 25s-aborted; the model payload excludes user email; analysis `handleAnalysis` rejects authorized/cross-site requests. No model call sends email addresses.

## App plane (MCP + API)

### Public landing page

- `Landing` renders `/` with the published server URL, guide URL and remote JSON configuration (`app/page.tsx:31`, `app/page.tsx:108-134`, `app/.well-known/_lib/discovery.ts:8-15`, `app/.well-known/_lib/skill.ts:9`). Requests for Markdown go to `GET /agent-markdown` instead (`proxy.ts:41`, `app/agent-markdown/route.ts:6-36`).
- The homepage supplies one title, description and static image for Open Graph and X cards (`app/page.tsx:14-29`). A sharing service reads the HTML and requests `public/brand/startfund-social.png` at `/brand/startfund-social.png` without signing in (`proxy.ts:56-60`). The test checks the public URL and the PNG dimensions (`tests/skill-surface.test.ts:213-230`).
- `AgentAudience` opens a setup dialog (`app/agent-audience.tsx:6-39`). `SkillCopy` waits for the browser to write the selected text to the clipboard. On failure, it shows the text for manual copying (`app/skill-copy.tsx:5-34`). The page does not configure the client or start OAuth. The user adds the server in their client and approves access there.
- `Landing` places one survey map behind the whole page. The office sits beside the hero and funding examples, or below setup on narrow screens (`app/page.tsx:108-134`, `app/landing.css:55-69`, `app/landing.css:150-169`). The setup command stays in Developer reference (`app/page.tsx:149-159`).
- The page follows the system color scheme, even without JavaScript. `ThemeToggle` lets the visitor choose light or dark, and the choice is kept in `localStorage` for every page (`app/theme.tsx`). The page, floors and desk lights use the same color scheme (`app/founder-journey.tsx:37-56`, `app/founder-journey.tsx:101-122`, `app/founder-journey.tsx:205-218`, `app/landing.css:1-31`).
- `FounderJourney` measures page scroll and observes layout changes. `officeProgress` uses the position of `#tools`, so expanding the developer reference does not rewind growth. `journeyFrame` expands the view above and below the founder across six reversible stages (`app/founder-journey.tsx:5-33`, `app/founder-journey.tsx:61-90`). The test compares heights at a fixed width to catch scenes that shrink as they widen (`tests/skill-surface.test.ts:129-140`).
- `Deck` draws stepped floors. Walkways connect the desks to the meeting room, kitchen, garden and games area (`app/founder-journey.tsx:269-276`, `app/founder-journey.tsx:290-351`, `app/founder-journey.tsx:373-412`). The characters and grant are illustrations, not account data.
- The server renders a still bedroom. With JavaScript enabled, the characters keep moving when scrolling stops. The office stays still if the visitor prefers reduced motion (`app/founder-journey.tsx:58-98`, `app/landing.css:208-235`).
- `Landing` selects the sample and featured logos on the server (`app/page.tsx:60-72`, `app/page.tsx:134-140`). `FundingLogo` resolves each mark and its fallback (`app/funding-logo.tsx:5-10`). Only `FundingLogoTile` needs client state. It shows initials if the image fails, including failures before hydration (`app/funding-logo-tile.tsx:12-28`).
- `LandingRadarPreview` filters samples by topic and renders the supplied logos without loading the full brand registry (`app/landing-radar-preview.tsx:11-35`, `tests/skill-surface.test.ts:166-174`). The examples do not call an agent, read an account or save a profile.

### Services

- **MCP gateway** `app/mcp/route.ts` — transparent POST-only proxy to the upstream (`MCP_UPSTREAM_URL`, default the Node service); forwards only MCP headers, injects `MCP_GATEWAY_SECRET` as `x-startfund-gateway`, strips hop-by-hop headers. Upstream: Node `mcp-server/`, the only MCP implementation. 14 public + 3 admin tools (billing tools live since 2026-12-27; the deployed Railway upstream lists all 17 on /health, VERIFIED).
- **OAuth** — Better Auth authorization server (`lib/accounts.ts`, `lib/mcp-oauth-options.ts`); CIMD by default; DCR is fail-closed behind `MCP_ALLOW_DCR==="1"` (`lib/mcp-oauth-options.ts:28`). Discovery `/.well-known/oauth-authorization-server/api/auth`. Production state since 2026-12-23: `MCP_ALLOW_DCR=1` and `MCP_ALLOW_UNAUTHENTICATED_DCR=1` are set (owner decision for the MVP agent flow, so any MCP client can self-register); `scripts/mcp-dcr-deploy-check.mjs` defaults to expecting on. Hardened by #135 (uniform synthetic metadata-fetch errors) and #139 (authorize rate limit 10 per 600s per IP, live-verified).
- **Funding REST API v1** — `/api/v1/{search,details,recommend,report,updates}`, scoped agency keys; `/api/agent/updates` journal. `/api/report` is plan-gated via `visibleReport` (`lib/visibility.ts`): Free gets round-robin top-3 matches per route capped at `FREE_VISIBLE_OPPORTUNITIES`, `totals.locked` set, ranges/highs recomputed from visible matches only — mirroring `/api/radar`; agency/service keys resolve to plan Pro (`lib/usage.ts:85`) so MCP consumers are unaffected. `/api/agent/updates` is metered per plan since #144 (Free 10/day, Pro 500/day; `proOnly` removed, scope `funding:updates` kept); the v1 agency path stays `bearerOnly`+`proOnly`.
- **What a company could apply for** (`lib/potential.ts`) — a pure function adds up published amounts by fixed rules: each grant once, one accelerator, one investor, credits apart, currencies never converted or added together. An offer that `needs:"investor"` (`lib/offers.ts`) doesn't count before Seed; its program's open tier counts instead if it has one, otherwise it's in `notCounted`. `withPotential` (`lib/potential-scan.ts`) computes it when it is read, from all matches and the funder directory, and it is never saved. My funding, `recommend` and `funding_report` show the same result. The landing page example (`app/landing-shortlist.tsx`) runs the same function for an invented project, with the real program offers and published figures (`figureOffer`/`isOffer`, `lib/published-figures.ts`) already on the catalog rows. On Free, `visiblePotential` (`lib/visibility.ts`) keeps the totals and counts and removes the names, links and quotes of locked matches. A match row shows the amount actually counted for it rather than a bigger whole-programme figure when the two differ (`rowAmountFigure`, `lib/match-copy.ts`); the dialog still shows the listing's own figure.
- **Products per account** (`lib/products.ts`, `app/api/products/route.ts`) — each product is a row in `profiles`: the first is `account:<accountId>`, later ones `account:<accountId>:<uuid>`. The account part always comes from the session. Pages name the product they show in the `x-startfund-product` header; otherwise the `startfund-product` cookie decides, and without a valid one the oldest product. `POST /api/radar` with the header set to `new` adds a product. Limits are in `productLimits` (`lib/plans.ts`) and are checked in the insert itself; a smaller plan only stops adding. Removing a product also deletes its digest subscription. Premium mail (`lib/premium-delivery.ts`) covers the account's topics and regions plus every product, and names the products each listing fits.
- **Account billing endpoints** (shipped 2026-12-27, PRs #193/#194) — `POST /api/account/checkout` (`app/api/account/checkout/route.ts`, agent handler in `lib/billing.ts`) creates a Stripe-hosted checkout session for the signed-in account and charges nothing itself; a human completes payment in the browser. Account OAuth identity only via `usageIdentity` (`lib/usage.ts`): 401 anonymous, 403 non-account credentials (service/agency keys, visitors), 409 already-paid or an open session for another account, friendly non-retryable 503 while payments aren't ready (below). Metered as action `checkout`, burst 3/min. `GET /api/account/billing` (`app/api/account/billing/route.ts`, `billingStatus` in `lib/account-state.ts`) is the read-only billing detail: plan, subscription `{status,tier}|null`, customer/issued flags, prices `{Pro 9, Premium 19}`, premiumEnabled, enabled. Pure DB read, no Stripe API calls, no secrets or Stripe IDs echoed. Overlaps `get_account_state`'s billing block by design: state stays the account overview, billing is the detail.
- **Browser billing** — `POST /api/billing/[action]` (`lib/billing.ts`). `portal` opens Stripe's customer portal; with `{plan}` it opens a `subscription_update_confirm` flow for that change (server-chosen price, falls back to the portal home if Stripe refuses it). `STRIPE_PORTAL_CONFIGURATION_ID` optionally selects the portal setup made by `scripts/stripe-setup.mjs`. `lib/billing-errors.ts` maps failures to user text: 503 when billing is not available, 502 when unknown. Plain http return URLs are accepted on loopback names only, including `*.localhost`.
- **Payments-ready check** (`lib/billing-readiness.ts`) — before opening Checkout, `checkoutCore` asks Stripe `accounts.retrieveCurrent()` whether `charges_enabled`, with an in-memory cache (true for 5 min, false for 30 s) and a timeout so a Stripe hiccup never blocks a real customer (fails open). Test mode is always ready. `GET /api/billing/status` carries `paymentsReady`; the pricing page shows a disabled "Payments open soon" button instead of an error, and existing subscribers can still manage billing. Documented in `STRIPE_INTEGRATION_TODO.md`.
- **Developer mode** (`lib/billing-state.ts`: `billingTestConfig`, `billingConfigFor`) — a live deployment can let specific verified accounts (`BILLING_TEST_EMAILS`) use a Stripe sandbox (`STRIPE_TEST_*` env vars) everywhere the plan is read or billing acts, while every other account stays live; the webhook accepts either secret but only for its own `livemode`. Documented in `STRIPE_INTEGRATION_TODO.md`.
- **WebMCP on /pricing** (shipped 2026-12-27, PR #190; runtime plan check #198) — `app/pricing/webmcp.ts` registers `startfund_subscribe` only when `document.modelContext?.registerTool` exists (Chrome origin trial; `navigator.modelContext` was removed in Chrome 152). Annotations carry `consequentialHint:true`, so the browser shows its own confirmation, and the page renders a confirmation card before any checkout call; cancel returns a cancelled string. The tool opens the same Stripe-hosted checkout. The binding human gates are the browser's consequential-tool prompt and the Stripe-hosted payment page; session creation alone never moves money.
- **x402 report adapter** (shipped 2026-12-27, PR #192; body cap + price clamp #197) — `POST /api/x402/report` (`app/api/x402/report/route.ts`, `lib/x402.ts`) sells one funding report per paid response to agents with no account, USDC, exact scheme, built on official `@x402/next` (`withX402`) + `@x402/core` + `@x402/evm` + `@x402/svm` (pinned 2.34.0), one `exact` payment option per configured payout network (Base EVM + Solana; the Solana entry makes the route payable by pay.sh-style buyers). Inert (route 404s) unless `X402_PAY_TO_EVM` or `X402_PAY_TO_SOL` is set; defaults `X402_NETWORK_EVM=eip155:84532` (Base Sepolia), `X402_NETWORK_SOL=solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` (devnet; mainnets are an owner env change), `X402_REPORT_PRICE=$2`, `X402_FACILITATOR_URL=https://x402.org/facilitator`. Refusals answer 402 (400 for malformed) with spec reason codes, never message-text matching; `settlement_pending` is not a failure and carries the tx hash. Replay refusal rides the facilitator verdict plus single-use on-chain nonces; no local settlements table. Invariant: never writes plan/entitlement/subscription state; payment buys the single response only. The `proxy.ts` allowlist admits the route without a beta session. See `docs/x402.md`.

## Security hardening (2026-12-28)

- Usage identity fails closed on any unresolved `Authorization` header and meters a dedicated `billing` action (`lib/usage.ts:52-62,67,110-114`, `lib/plans.ts:1-4`, `lib/billing.ts:196-219`). Trusted client IP comes from `x-vercel-forwarded-for` on Vercel or `RADAR_TRUSTED_IP_HEADER`; otherwise authenticated identities fall back per identity and cookie-less visitors share an anonymous bucket.
- Concrete magic-link verify route enforces `10/min` per trusted client IP before token lookup (`app/api/auth/magic-link/verify/route.ts:42`, `lib/usage.ts:268-284`).
- Report Markdown escapes HTML in labels/text and sanitizes link destinations; suggestion URLs reject whitespace/markdown characters (`lib/funding-report.ts:217-235`, `lib/suggestions.ts:7-18`).
- HTML and API responses send HSTS; `X-Powered-By` is disabled (`next.config.ts:4-35`). MCP/agent images pin the Node base digest and run as `node`; the MCP image copies only runtime `.mjs` files (`Dockerfile.mcp-node:3-7`, `Dockerfile.agent:7-20`). CI checkout keeps no persisted credentials (`test.yml:15-19`).
- Local SQLite dir is `0700` and DB/WAL files `0600`; production without Turso fails closed unless `RADAR_DB_LOCAL=1` (`lib/database.ts:146-175`, `lib/database-target.mjs:37-44`).

## Removed: Eve

Eve (the `eve` dep, `withEve`, `agent/`) previously supplied cron scheduling and an Anthropic-only model wrapper. Phase A replaced both (runner + `lib/model.ts`) and removed Eve; its tool wrappers were thin `defineTool` shims over `lib/` functions, harvested into the Hermes plan before deletion.

## Removed: Rust MCP and crawler

The Rust MCP server and Rust crawler were retired (#121, #217). Node `mcp-server/` is the only MCP implementation, and the app gateway defaults to its Railway service. Railway services are not deleted by this code change.
