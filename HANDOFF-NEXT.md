# Handoff: Startfund app + MCP + autonomous pipeline (2026-12-23, evening; updated 2026-12-25)

Provenance markers: `*` verified this session (ran it, saw output) · `†` reported (subagent/prior record, not re-confirmed) · `‡` inferred. Untagged reads as verified.

Supersedes the earlier 2026-12-23 handoff (which described pre-merge state: "no PRs merged, model drafts off"). Corrections are noted inline.

## Security audit session — 2026-12-25 (IN PROGRESS, stopped at user request)

User request: act as senior security expert / red team, attack the repo, then create a fresh `audit/` folder with an `INDEX.md` and one ADR-style MD file per vulnerability (`V1.md`, `V2.md`, …), all tracked in the index. User later asked for parallel subagent lanes, one vulnerability per lane, with questions back on unclear edge cases. Then: "update the handoff and stop here." **No `audit/` files exist yet. No code fixes started. Working tree was clean at HEAD `da3bc0f` before this handoff edit.**

### What ran (* verified)

- `npm test` → 430/430 pass.
- `npm audit --omit=dev --json` → 0 known vulnerabilities.
- Read `proxy.ts`, `next.config.ts`, all `.github/workflows/*`, `Dockerfile*`, `vercel.json`, `Cargo.toml`, both crate manifests, core auth/billing/usage/visibility/mcp-token modules, and Next's compiled matcher in `.next/static/0Y31BlxfKFezzKBchtXa5/_clientMiddlewareManifest.js`.
- Four subagent lanes launched for: (1) auth/OAuth/MCP/access control, (2) SSRF/injection/crawler/LLM, (3) secrets/CI/supply chain, (4) frontend/billing/business logic. **Only lane 3 completed.** Lanes 1, 2, 4 failed with `Free usage limit reached` and produced no results.

### Candidate findings from lane 3 (not yet verified to filing standard, not yet written as V files)

1. **`.dockerignore` omits secrets and local state** — `.dockerignore` contains only `target`, `node_modules`, `.next`, `.git`; `Dockerfile.agent:14` runs `COPY . .`. Working-tree `.env.local`, `.vercel/`, `.radar/` (local SQLite DBs), `.output/` are in the Docker build context. High if the image is built and pushed. *Fix: add `.env*`, `.vercel`, `.radar`, `.output`, `.agents` to `.dockerignore`.*
2. **Real Vercel OIDC JWT in `.env.local`** — key name `VERCEL_OIDC_TOKEN`; decoded claims: `iss=https://oidc.vercel.com/teleshops-projects`, `aud=https://vercel.com/teleshops-projects`, `sub=owner:teleshops-projects:project:startfund:environment:development`, `iat=1796585331`, `exp=1796628531` (2026-12-07, expired). File is gitignored and not in git history. Low/Medium now; rotate if ever reused. Do not print the value.
3. **GitHub Actions unpinned and `rust.yml` has no `permissions:` block** — `test.yml:16-17` uses `actions/checkout@v4`, `actions/setup-node@v4`; `rust.yml:11,12,15` uses `actions/checkout@v4`, `dtolnay/rust-toolchain@stable`, `Swatinem/rust-cache@v2`; `rust.yml` triggers on `pull_request` with inherited default token permissions. `test.yml:9-10` correctly sets `contents: read`. Medium. *Fix: pin all actions to full commit SHAs, add top-level `permissions: contents: read` to `rust.yml`.*
4. **Ego browser installer strips Gatekeeper quarantine with no checksum/signature check** — `.agents/skills/ego-browser/scripts/install.sh:185-187` runs `xattr -dr com.apple.quarantine` after `curl` from `https://cdn.ego.app/setup/...`, no hash verification. Local developer tooling only (`.agents/` gitignored). Medium. *Fix: verify pinned SHA-256 and code signature before install; do not strip quarantine.*
5. **Mutable Docker base image tags** — `Dockerfile.agent:6` `node:24-slim`; `Dockerfile.crawler:3,10` `rust:1-bookworm` / `debian:bookworm-slim`; `Dockerfile.mcp:2,12` `rust:1-alpine` / `scratch`. Low. *Fix: pin image digests.*
6. **`skills-lock.json` hash mismatch** — recorded hash differs from installed `.agents/skills/ego-browser/SKILL.md`; hash method is undocumented so this may be a method difference, not tampering. Low confidence, not verified. `skills-lock.json` is gitignored (`.gitignore:22`).

### Areas checked and found already hardened (avoid re-reporting as bugs)

- `proxy.ts` default-denies pages and API routes; public allowlist is explicit (`/`, `/agent-markdown`, `/api/waitlist`, `/api/digest/unsubscribe`, `/mcp`, `/SKILL.md`, `/SKILLS.md`, `/openapi-v1.yaml`). Matcher exclusions are prefix-anchored (`login`, `admin/sign-in`, `admin/access`, `api/auth`, `api/billing/webhook`, `s/`, static assets, `brand/`); no existing route abuses a prefix gap.
- `app/api/billing/webhook` is excluded from proxy on purpose and validates Stripe signature (`lib/billing.ts:131-140`).
- Cron routes compare `Authorization: Bearer CRON_SECRET` via SHA-256 timing-safe `sameSecret`.
- All `/api/admin/*` routes gate on `isAdmin` Bearer token (404 on wrong/missing).
- SQL uses prepared parameters throughout `lib/database.ts`; `lib/usage.ts` metering is a single atomic SQL statement.
- CIMD client metadata fetch (`@better-auth/cimd` Node transport) enforces HTTPS, rejects private/reserved hosts, resolves and pins DNS, limits concurrency; failure errors collapsed by `uniformClientMetadataFetch`.
- `lib/mcp-token.ts` verifies signature against app JWKS, issuer, audience, exp, and `mcp:tools` scope; Rust `auth.rs` pins RS256/ES256, validates issuer/aud/exp/nbf with skew, timing-safe comparisons, redacts tokens in Debug.
- `lib/outbound.ts` caps concurrency; `lib/model.ts` `safeModelBaseURL` rejects non-HTTPS and private/loopback/metadata hosts.
- `dangerouslySetInnerHTML`/`eval`/`innerHTML` sink grep found no hits in app/lib code.

### Blockers and limits

- Remaining three audit lanes did not run (subagent provider usage limit). They must be re-run or done inline next session.
- `cargo audit` not run: local cargo is broken (`libllhttp.9.4.dylib` missing), same host issue as #152.
- No live prod probes were sent (no external calls without explicit approval).
- Previously fixed pen-test items (#128, F1, F2, #137, #126, #127, #132) were not re-tested against prod this session.

### Next actions (in order)

1. Confirm with user whether to rerun remaining audit lanes (subagents may be quota-blocked) or audit them inline.
2. Audit: auth/OAuth/DCR/MCP/API v1/admin/agency keys; SSRF/crawler injection/LLM prompt-injection; frontend XSS/billing/webhook/IDOR.
3. Create `audit/INDEX.md` + `audit/V1.md`, `V2.md`, … using ADR shape: Title, Status, Date, Severity, Confidence, Priority, Context, Finding, Attack path, Evidence (file:line), Impact, Decision / Remediation, Consequences / regression test, References. Track all in `INDEX.md` with status and links.
4. Verify candidate findings 1–6 above, assign V numbers, write files.
5. Ask user before any fix PR/lane work; one fix per branch per carried git rules.

## Headline state

- *Everything through PR #150 is merged and deployed.* Full local suite *422/422* at the #148 gate, `tsc --noEmit` 0, `next build` 0. GitHub Actions remains billing-blocked, so the local suite is the merge gate (carried rule).
- *Prod:* `https://startfund.ironvale.llc` (Vercel project `teleshops-projects/startfund`, **Hobby plan → max 2 cron jobs**, both slots used). Home/catalog/MCP endpoints healthy; DCR **on** since 2026-12-23 evening (owner decision for the MVP agent flow: any MCP client can self-register; hardened by #135 uniform errors + #139 authorize rate limit; `POST /api/auth/oauth2/register` → 201, drift check expects on).
- *Scope A LIVE — model features run on the owner's OpenAI key.* `OPENAI_API_KEY` (sensitive) + `RADAR_MODEL_PROVIDER=openai` set on Vercel production; model defaults to `gpt-4.1-mini` (`RADAR_MODEL_NAME` unset). Verified end-to-end: local `generateStructured` call `{"ok":true}`, and a live in-browser analysis on a Stripe scan returned real model output. **DeepSeek swap later is env-only:** set `RADAR_MODEL_BASE_URL=https://api.deepseek.com/v1` + swap the key + `RADAR_MODEL_NAME=deepseek-chat`; `safeModelBaseURL` (https-only, private-host-blocked) and the `.chat()` routing for compatible endpoints shipped in #132.
- *Feedback toolkit LIVE (#148):* 12th public MCP tool `submit_feedback` (kind feedback/dispute/ticket, `userConsent:true` required, account-bound, SF-prefixed ids, Free 5/day). Live E2E: consent-false 400, consent-true 201 `SF-546566fb`, row stored account-bound, admin queue at /admin. **Ping email did NOT land — #151 open** (pingTeam swallows failures by design; Resend log shows no send).
- *README restructured for open source (#149):* logo header, hero/catalog/dashboard screenshots (`docs/assets/readme/`), dated data table (259 listings, 85 funders, 10 sources), named-node mermaid flow, 4-step agent connect with exact config bytes, roadmap linking open issues, benchmark preserved in a details block. AI-tell detector 2/100. Skill tool lists fixed in #150.
- *Correction to prior handoff:* "Model drafts are off in prod" is no longer true (see above). `ANTHROPIC_API_KEY` remains set but unused.
- ⚠ *Free analysis quota is currently 0* on the owner account (`analysis.remaining:0` — trial consumed by E2E verification). Knobs: `FREE_ANALYSIS_TRIAL`, `PRO_MONTHLY_ANALYSES`, or grant the account a paid plan. Outreach drafts for Free stay template-only by design (`lib/outreach.ts` gate).

## Autonomous pipeline (the owner's "let it run" requirement)

- *One Vercel cron does everything:* `GET /api/cron/crawl-funding` @ **03:00 UTC** → `runFullPipeline()` runs four groups concurrently via `Promise.allSettled` (#123): **crawl** (`runScheduledCrawlers`), **funder-scan** (`syncFunders` + known-source + outcome crawlers), **discovery** (`catalog` + `runFundingDiscovery`), **briefs** (`runFundingBriefs`, model-backed). Second cron: `/api/cron/premium-delivery` @ 14:00 UTC. Trust boundary: `CRON_SECRET` via `sameSecret` (constant-time, length-safe since #132).
- *Why folded:* Hobby allows 2 crons; adding separate funder-scan/discovery crons was impossible. The Railway runner (`scripts/agent-runner.ts` + `Dockerfile.agent`) is **kept as an ad-hoc ops tool, not deployed** (run manually via `npx tsx scripts/agent-runner.ts --job <name>` with Turso env). PR **#122** (fixes `Dockerfile.agent` `NODE_ENV=production` dropping `tsx`) is **OPEN, owner decision: merge or retire**.
- *Briefs (scope B slice 1+2, #124/#125/#131):* nightly, capped at 5 per run (hardcoded default, `lib/briefs.ts:49`, dep-injectable; *correction:* earlier text of this handoff and ARCHITECTURE.md named a `BRIEFS_PER_RUN` env knob that never existed in code — caught by the Phase-3 planner's grep) applying-status opportunities without a brief; prompt-hardened (untrusted `<listing>` delimiters, clipped inputs, bounded output schema); stored draft-only in `funding_briefs`; read via `GET /api/briefs` (accountOnly) → `/app` "Funding briefs" panel (escaped text, https-guarded server-side links, verify-at-source label). *Live now: `200 {"briefs":[]}`; panel shows its empty state.*
- ***First full autonomous run: 2026-12-24 03:00 UTC.*** Verify after: `funders` freshness, new `opportunity_suggestions`, `/api/briefs` populated + panel rendering, no group failures (Vercel runtime logs for the cron invocation; `CRON_SECRET` is sensitive so the route cannot be triggered manually).
- *Archive/reopen live (#114/#115):* delisted/expired opportunities archive atomically with refresh; returning items un-archive and re-signal through existing journal types.

## Security posture (two pen-test passes today)

- *Unauth pass:* no exploitable Critical/High. Held: DCR off, all `/api/*` default-deny, cron gate, Railway upstreams reject forged tokens, strong headers/cookies, no secrets in bundles.
- *Authed pass (Free-plan session):* held: proOnly gates (no data in errors), `/api/v1/*` bearerOnly, Free cannot mint agency keys, admin routes 404, draft-IDOR, share IDs unenumerable, **zero locked-match leakage in RSC/flight payloads**, CSRF, `analyze_company` SSRF blocks.
- *Fixed today:* **#128** `/api/report` Free paywall bypass → `visibleReport` gate (#133, prod-E2E'd); **F2** share snapshots publishing 8 matches on Free → plan-aware cap in `publicSnapshot` (#135, E2E: new Free share shows exactly 5 rows); **F1** unauth CIMD probe oracle (`authorize?client_id=<url>` echoed failure reasons) → `uniformClientMetadataFetch` collapses all failures to one synthetic 404 (#135, E2E: identical errors for content-type-mismatch and 404 cases).
- *Security items resolved 2026-12-23 evening:* **#126 FIXED — magic-link login works in prod.** Root cause: `ironvale.llc` was absent from the Resend account entirely (not merely unverified). Fixed via Resend CLI (owner-approved auth) + Cloudflare CLI: domain created (us-east-1), 4 DNS records added/updated (orphaned eu-west-1 `rsend` CNAME repointed), `resend domains verify` → verified, CLI test send accepted, live probe `POST /api/auth/sign-in/magic-link` (real-format recipient) → `200 {"status":true}`. Caveat: Resend rejects `@example.com` recipients with the same 422 — never probe with example.com. No app env/code change needed. **#137 CLOSED** — authorize path rate-limited 10/600s (#139), live-verified (10× 400 then 429). Remaining: **#136** product call (Free catalog q-enumeration, accept vs meter).
- *#127 closed as false positive* (the `next` param is validated in `accountCallback`, `lib/accounts.ts`).

## Topology (corrected)

- *Vercel* = app + both crons + model features + Turso connection. *Railway* (`startfund-mcp`, production env) = **MCP servers only**: `mcp` (Node gateway), `mcp-rust`, `crawler` (Rust) — all Online. ‡Correction to older records that said the Rust crawler was undeployed: it runs on Railway (also recorded in `ARCHITECTURE.md`).
- *Gateway upstream:* `MCP_UPSTREAM_URL` absent from Vercel prod → `app/mcp/route.ts` defaults to the **Node** upstream (`mcp-production-e2dfd411`; the red-team docs' `e2efd411` spelling is a typo that 404s). *Rust MCP cutover still pending*; runbook `docs/mcp-cutover-runbook.md`, smoke gate hardened by #112 (`--require-all` strict mode).
- *Correction (2026-12-25 evening):* an earlier version of this handoff claimed the Railway mcp/mcp-rust redeploy succeeded and was healthy. That was wrong: the `railway up` deploys FAILED (see the Open production issues section) and the health check only proved the stale Dec-15 deployment was serving. Do not trust that earlier claim.

## Open production issues (2026-12-25 evening)

- *Railway mcp + mcp-rust deploys — RESOLVED 2026-12-25.* The earlier `railway up` failed (Railpack "No start command detected"; no dockerfilePath/source was set on the services). Fixed via the Railway API (token at ~/.railway/config.json user.token): set mcp dockerfilePath=Dockerfile.mcp-node (#174) and mcp-rust dockerfilePath=Dockerfile.mcp; a first mcp-rust build failed E0596 from #167 (granted not mut) fixed in #177. Redeployed both via `railway up` and WATCHED to terminal status: mcp bd80e4c4 SUCCESS, mcp-rust 485c23fc SUCCESS. The live MCP edge now runs current main (12 tools incl. submit_feedback; #167/#169 gates active). Live OAuth tools/list re-confirmation is optional (needs consent in the user's browser).
- *EU catalog stale >36h + update journal stalled (~31d).* The 03:00 UTC cron DOES run (pipeline_runs 12-24 + 12-25, all groups ok, ~70s) but the EU search API takes ~150s per call locally, which exceeds the Vercel serverless cron budget, so EU never refreshes in prod [INFERRED from local probe latency + prod staleness; prod cron logs not retained]. Recommendation: move the daily crawl to the long-running Railway runner (scripts/agent-runner.ts, #117/#122) or chunk the EU fetch; owner decision.
- *Pipeline group ms always 0* (timedGroup measured before awaiting) — fixed #175; the journal now records real durations.
- *Fresh-agent black-box stress test (2026-12-25):* login, OAuth DCR+consent+token (scope mcp:tools offline_access), negative auth checks, and /app /catalog /pricing all PASS; MCP read path healthy (search_funding, get_funding_updates, funding_report, analyze_company). Access-token revoke returns 400 unsupported_token_type by design for self-contained JWTs (refresh revoke works) — informational. Leftovers to clean via Turso when convenient: client blackbox-qa-2026-12-25, ticket SF-5e142b33.

## Stripe live-mode status (2026-12-26)

- *Live keys + webhook set; payments gated on Stripe identity approval, not on code.* Owner completed KYB (Ironvale Technologies LLC, acct_1Ufh3yLxQ23rkfAT) and is in the Stripe startup program. Set on Vercel production: STRIPE_SECRET_KEY (rk_live_, owner-supplied), STRIPE_PRICE_ID=price_1UqwbWLxQ23rkfATtAVrXw8v (Pro $9), STRIPE_PREMIUM_PRICE_ID=price_1UqwbWLxQ23rkfATSRaAOrIq (Premium $19), STRIPE_WEBHOOK_SECRET (whsec_ from the live endpoint we_1Ur2HOLxQ23rkfATkl3ZZNRh -> https://startfund.ironvale.llc/api/billing/webhook, events: checkout.session.completed, customer.subscription.created/updated/deleted). /api/billing/status returns enabled:true premiumEnabled:true.
- *BLOCKER (Stripe-side, owner action):* account charges_enabled=false because a person identity check is past_due (ID document rejected as not acceptable for the US region + proof_of_liveness due). Stripe rejects ALL checkout-session creation ("No valid payment method types") until verification passes — confirmed via CLI independent of the app key. Enabling Card/Apple Pay/Link did NOT clear it. Owner must re-upload an acceptable US gov ID + complete liveness in the Stripe dashboard; then payments work with zero code change.
- *Money path security CONFIRMED-SAFE (fresh review 2026-12-26):* webhook signature enforced before any mutation; checkout price from server config (re-verified livemode/active/usd/amount), entitlement only at webhook with owner match; billing error log server-side only (client gets generic 502); no literal secrets in tracked code; webhook replay idempotent (event.id dedupe + INSERT OR IGNORE + created-at guard).
- *Observability:* #186 added a server-side Stripe error log on checkout/portal failure (previously a silent 502) — this is what diagnosed charges_enabled. Keep it.
- *Launch video:* docs/assets/startfund-launch.mp4 (20s, 1080p, story arc) + README link, #187.

## Blocked / parked (all need owner input)

- *Stripe identity verification (charges_enabled=false):* owner must re-upload acceptable US ID + liveness in Stripe dashboard; until then no live payment can be created. Everything else on the money path is live and verified. Re-check with `stripe get /v1/account --live | grep charges_enabled`.
- ***#118 DONE (2026-12-23):*** cleanup executed via owner-approved `turso auth login` — 6 of the 7 listed audit clients found (one already absent; count corrected in the issue), deleted with both `shared_scans` rows; post-check 0 remaining, 13→7 total clients, legitimate rows untouched. Turso CLI stays authed as `sarthib7` for future ops (delete path: `turso db shell startfund "<SQL>"`; always verify-then-delete).
- *#136* (catalog enumeration accept-vs-meter) — owner decision. (#122 merged 2026-12-23.) *#151* (feedback ping silent failure), *#152* (cargo untestable on host: libllhttp dylib; Rust tools.rs list hand-synced).
- *Phase B — Hermes funding agent:* planned, not built. `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md` (architecture, harvested 10-tool inventory, milestones). Owner wants a full-fledged funding agent later; the briefs job is its first autonomous slice.
- *Phase 3 — proactive next-open prediction:* not built; reopen detection (#115) is reactive. Needs cadence data the curated catalog lacks.
- *Audit gaps (older, unchanged):* curated accelerator deadlines are hand-edited constants; list growth is human-gated (admin review queue); no cron-failure alerting.

## Key references

- `ARCHITECTURE.md` (root, current — updated for the fold, briefs, gating, Railway correction).
- Hermes plan: `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md`.
- Red-team record: `research/redteam-{inputs,protocol,fix-coordination}.md`. MCP docs: `docs/mcp.md`, `docs/mcp-cutover-runbook.md`, `docs/mcp-client-matrix.md`.
- Drift check: `node scripts/mcp-dcr-deploy-check.mjs` (default now expects DCR **on**; pass `--expect-dcr off` only if the policy changes back).

## Operating rules carried forward

- Local `tsc` + targeted tests before push; full suite before merge; never merge on red (Actions billing-blocked → local suite is the gate).
- Small PRs, one fix each; stack dependent PRs; never push to `main`; merge only on explicit owner authorization.
- Ask before any deploy, Railway/Vercel mutation, or DB mutation. Prod deploys: prefer merging `main` (auto-deploy) or `vercel redeploy <existing-prod-url>` over `vercel --prod` from a dirty tree.
- Sensitive Vercel env values (`TURSO_*`, `CRON_SECRET`, `OPENAI_API_KEY`, `RESEND_API_KEY`) are write-only by design — never readable via CLI; plan verifications accordingly (behavioral probes, not env reads).
- Browser work uses Ego Browser against the owner's live session; magic-link login is fixed (#126 closed) so sign-out is recoverable, but still avoid dropping the owner's live session without asking; track Free-plan quota spend (scan 5/day, assistant 20/day, auth 5/day) during testing.
