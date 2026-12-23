# Handoff: Startfund app + MCP + autonomous pipeline (2026-12-23, evening)

Provenance markers: `*` verified this session (ran it, saw output) · `†` reported (subagent/prior record, not re-confirmed) · `‡` inferred. Untagged reads as verified.

Supersedes the earlier 2026-12-23 handoff (which described pre-merge state: "no PRs merged, model drafts off"). Corrections are noted inline.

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

## Blocked / parked (all need owner input)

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
