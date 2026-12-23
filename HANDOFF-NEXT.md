# Handoff: Startfund MCP + pipeline (2026-12-23)

Provenance markers: `*` verified this session (ran it, saw output) · `†` reported (subagent/prior record, not re-confirmed) · `‡` inferred. Untagged reads as verified.

## Headline state

- *DCR closed in production.* Unauthenticated Dynamic Client Registration was live (regression: the 2026-12-15 remediation's `MCP_ALLOW_DCR=0` never landed — the prod flags dated from ~12-06). Removed `MCP_ALLOW_DCR` + `MCP_ALLOW_UNAUTHENTICATED_DCR` from Vercel **production**, redeployed clean `main` (`8a664e3`) as `startfund-mgifdy14y` via `vercel redeploy` (not `vercel --prod`, to avoid uploading a dirty local tree).
  - *Live after:* `POST /api/auth/oauth2/register` → `403 {"error":"access_denied","error_description":"Client registration is disabled"}`; discovery `registration_endpoint` absent; `node scripts/mcp-dcr-deploy-check.mjs` → `OK observed=off`, exit 0; homepage `200`.
  - ‡Reversible: re-add both flags `=1` + redeploy re-enables DCR for a ChatGPT custom connector. `SKILL.md`'s "DCR is not advertised" is accurate again. Turning DCR off does not affect CIMD clients (Claude/Cursor).
- *Gateway proxies the Node upstream.* `MCP_UPSTREAM_URL` is absent from Vercel production, so `app/mcp/route.ts:6` defaults to Node `mcp-production-e2dfd411`. The **Rust cutover never happened**; Rust (`mcp-rust-production`) is live but idle. ‡Both upstreams healthy (Node + Rust `/health` 200, 14 tools). Note: the red-team docs misspell the Node host as `e2efd411` (404); canonical is `e2dfd411`.
- *Model drafts are off in prod.* `RADAR_MODEL_PROVIDER` is unset, so `lib/outreach.ts` + `lib/analysis.ts` fall back to templates. `ANTHROPIC_API_KEY` is set but unused now that the model path is provider-agnostic.

## Open PRs (none merged; `origin/main` = `8a664e3` / PR #111)

| PR | Branch | What | Gate |
| --- | --- | --- | --- |
| #112 | `fix/mcp-cutover-smoke-strict-gate` | Smoke-gate strict mode + `WWW-Authenticate` challenge validation | local tests green |
| #113 | `feat/mcp-dcr-deploy-check` | DCR deployed-config drift check (`scripts/mcp-dcr-deploy-check.mjs`) | local tests green; live demo caught the open-DCR drift |
| #114 | `feat/opportunity-archive` | Pipeline phase 1 — archive delisted/expired opportunities | 5 tests green |
| #115 | `feat/opportunity-reopen` | Pipeline phase 2 — un-archive on reopen (**stacked on #114**) | 7 tests green |
| (new) | `feat/eve-free-pipeline` | **Phase A** — pluggable model client + standalone cron runner + **Eve removed** | tsc 0, `next build` 0, `npm test` 371/371 |

Merge order: #114 → #115 (retarget #115 to `main` after). #112/#113/#116 independent. GitHub Actions is billing-blocked, so local targeted tests are the merge gate (per the prior handoff's operating rule).

## Phase A — Eve-free pipeline (branch `feat/eve-free-pipeline`, NOT deployed)

Three lanes, all verified (*tsc 0, `next build` 0, full suite 371/371*):
1. *`lib/model.ts`* — provider-agnostic client on `ai@7` (`generateText` + `Output.object`; `generateObject` is runtime-deprecated in this version). `RADAR_MODEL_PROVIDER` ∈ {openai, anthropic, groq, google} + matching `*_API_KEY` + `RADAR_MODEL_NAME`. `lib/outreach.ts` + `lib/analysis.ts` refactored off `eve/client`, preserving template fallback, memo, concurrency caps, schema, 25s timeout, `RADAR_AGENT_SECRET` gate. Added `@ai-sdk/openai@4.0.143` + `@ai-sdk/anthropic@4.0.127`.
2. *`scripts/agent-runner.ts` + `Dockerfile.agent`* — standalone cron runner replacing the Eve schedules. `--job funder-scan|discovery|outcomes|crawl|all`; reuses the `lib/` job functions unchanged; env-driven DB.
3. *Eve removed* — deleted `agent/` (agent.ts, tools/*, channels, schedules, instructions, skills), `.eve/`, `lib/analysis-agent-auth.ts`, `tests/agent-model.test.ts`; removed `withEve` (`next.config.ts`) + `eve build` (`scripts/build.mjs`) + the `eve` dep; decoupled `tests/usage.test.ts` (dropped the Eve-auth test) and `tests/funding-report.test.ts` (dropped the Eve-tool schema cross-check). The 10 Eve tool wrappers were thin shims over `lib/` — descriptions/schemas harvested into the Hermes plan before deletion.

**⚠ Operational note for merge+deploy:** removing Eve removes the `funder-scan` (@05:48) and `daily-catalog`/discovery (@09:17) schedules. The Vercel cron @03:00 (`/api/cron/crawl-funding` → `runScheduledCrawlers`) is untouched and keeps the main catalog fresh. But `syncFunders` (VC directory) + `runFundingDiscovery` (new-opportunity discovery) will have **no scheduler until `Dockerfile.agent` is deployed on a cron** (Railway recommended). ‡It is unknown whether the Eve schedules were actually running in prod before this (Eve deployment was never confirmed), so this may be closing a gap that already existed rather than creating one.

## Blocked / parked

- ***BLOCKED — cleanup of 7 audit OAuth clients*** (1 `probe-check` = `XbrdjKfkeWluGOOigLdjUXfxumSDCmch`, 6 `REDTEAM-PROBE-2`). Created during the live DCR red-team while registration was open. Cannot reach prod Turso: `vercel env pull` returns `[SENSITIVE]` for `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN`; local `turso` CLI is not logged in. Need the owner to paste both Turso values, run `turso auth login`, or run the SQL (delete `oauthClientResource` then `oauthClient` by the 7 exact `clientId`s; verify 7 → 0). DCR is now off, so no new junk clients can be created — 7 is the final count.
- *Phase B — Hermes funding agent:* planned, not built. `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md` (architecture, harvested 10-tool inventory, open decisions, milestones). Owner wants a full-fledged funding agent on a pluggable key, deployed as its own instance, later.
- *Phase 3 — proactive next-open prediction:* not built. Phase 2 (#115) detects reopening reactively (when a source relists). Predicting a next-open date + re-probing closed programs needs cadence data the curated catalog lacks.
- *Audit gaps (from the 2026-12-22 pipeline review):* curated accelerator deadlines are hand-edited constants (`verifiedAt` inert); list growth is human-gated (admin review queue); Rust crawler built but undeployed; no cron-failure alerting.
- *Rust MCP cutover:* still pending (M2). `MCP_UPSTREAM_URL` unset → Node serves prod. Runbook `docs/mcp-cutover-runbook.md`; smoke gate now hardened by #112.

## Key references

- Architecture: `ARCHITECTURE.md` (root, new).
- Hermes plan: `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md`.
- Audit + remediation record: `research/redteam-{inputs,protocol,fix-coordination}.md`.
- MCP guide / cutover: `docs/mcp.md`, `docs/mcp-cutover-runbook.md`, `docs/mcp-client-matrix.md`.

## Operating rules carried forward

- Run `npx tsc --noEmit` + targeted tests locally before pushing; never merge on red.
- Small PRs, one feature/fix each; stack dependent PRs; never push to `main`; leave PRs open for owner review unless explicitly told to merge.
- Ask before any deploy, push, Railway/Vercel mutation, or database mutation. Do not move production traffic without explicit approval.
- For prod deploys prefer `vercel redeploy <existing-prod-url>` over `vercel --prod` from a dirty local tree.
