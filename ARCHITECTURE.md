# Startfund architecture

Living architecture file. Records implemented architecture only, with `path:line` citations. Proposed/unbuilt designs live in `docs/superpowers/plans/`, not here.

Last updated: 2026-12-23 (Phase A — Eve-free pipeline; commit pending on `feat/eve-free-pipeline`).

## Overview

Startfund is a source-backed startup-funding catalog + Funding Radar + MCP server. Three planes:

- **Data plane** — crawls funding sources, stores opportunities/funders/signals in Turso (libSQL), refreshes on a schedule and lazily on read.
- **App plane** — Next.js 16 app (Vercel): catalog/radar UI, accounts, billing, the public MCP gateway, the funding REST API.
- **Agent plane** — a pluggable-key model client for drafts/analysis, plus a standalone cron runner for the pipeline jobs. (A full "Hermes" funding agent is planned, not built — see `docs/superpowers/plans/2026-12-23-hermes-funding-agent.md`.)

## Data plane

### Stores (`lib/database.ts`)
Schema is created inline (no migration files), `CREATE TABLE IF NOT EXISTS`. Connection picks remote Turso vs local SQLite via `lib/database-target.mjs` + `TURSO_DATABASE_URL` (`lib/database.ts` `open()`).

| Table | Role | Cite |
| --- | --- | --- |
| `sources (name, scanned, data)` | per-source catalog cache; `data` is one JSON blob of that source's whole list | `lib/database.ts:26` |
| `opportunities (id, source, program_id, data)` | flattened live copy; wiped + reinserted per source each refresh | `lib/database.ts:33`, `lib/store.ts:62-66` |
| `opportunity_archive (id, source, ..., closeReason)` | delisted/expired opportunities retained (not deleted) | `lib/database.ts:33-34`, `lib/archive.ts` |
| `funders (id, kind, name, status, ...)` | tracked VC/accelerator/grant directory; status-flipped, never deleted | `lib/database.ts:48`, `lib/funders.ts` |
| `signals` + `signal_events` | append-only change journal (trigger-maintained) | `lib/database.ts:35-46` |
| `raw_snapshots` | fetched bodies, 14-day retention | `lib/store.ts:24-27` |
| `crawler_state`, `crawler_hosts` | watermark scheduler + per-origin leases/429 backoff | `lib/scheduled-crawlers.ts:23-27` |
| `opportunity_suggestions` | discovery review queue (pending/approved/rejected) | `lib/database.ts:64`, `lib/suggestions.ts` |

### Refresh path (`lib/store.ts:54-92`, `sourceRows`)
On a catalog/radar read past the 20-min TTL (`lib/store.ts:17`), or on schedule: fetch+parse the source (`observeSource`), read `priorRows`, then in ONE atomic `store.batch(writes)`:
1. `reopenStatements` — un-archive items that returned and are no longer Closed (`lib/archive.ts`, `lib/store.ts:64-70`).
2. `archiveStatements` — archive dropped (`delisted`) / now-Closed (`expired`) items (`lib/archive.ts`).
3. `DELETE FROM opportunities WHERE source=?` + reinsert current rows.
4. Per-item signal INSERT (`Newly observed` / `Deadline changed`) + `sources` blob rewrite.

A returning item is re-signalled by the existing per-item logic; the archive row deletion durably records the reopen. No separate event type (keeps the MCP `get_funding_updates` contract unchanged). `listingStatus` derives Open/Rolling/Late/Forthcoming/Closed at read time (`lib/domain.ts:191-196`); Closed is hidden from catalog/radar (`lib/store.ts:229`, `lib/domain.ts:219`).

### Jobs (`lib/scheduled-crawlers.ts`, `lib/funders.ts`, `lib/store.ts`)
Pure TypeScript data jobs (no LLM): `runScheduledCrawlers` (`:123`), `runKnownFundingCrawlers` (`:107`), `runFundingOutcomes` (`:144`), `runFundingDiscovery` (`:148`), `syncFunders` (`lib/funders.ts:740`), `catalog` (`lib/store.ts:212`). Each source is gated by `crawler_state.next_run` (daily cadence), so repeat/concurrent runs are idempotent and cheap.

### Scheduling (two triggers, no Eve)
- **Vercel cron** `vercel.json`: `GET /api/cron/crawl-funding` @ 03:00 UTC → `runScheduledCrawlers()`; trust boundary `Authorization: Bearer <CRON_SECRET>` via `timingSafeEqual`, 401 otherwise (`app/api/cron/crawl-funding/route.ts:7-13`). Also `/api/cron/premium-delivery` @ 14:00 UTC.
- **Standalone runner** `scripts/agent-runner.ts` (replaces the former Eve schedules): `--job funder-scan|discovery|outcomes|crawl|all`, dispatched by `resolveJob` (pure) → `runJob` (sequential), exit 0/1/2, `import.meta.main`-guarded. DB is env-driven, so it runs anywhere with `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN`. Containerized by `Dockerfile.agent` (one-shot; Railway cron / restart policy drives recurrence). `funder-scan` = `syncFunders` + (`runKnownFundingCrawlers` ∥ `runFundingOutcomes`); `discovery` = `catalog({limit:1})` + `runFundingDiscovery`.

## Agent plane (model path)

`lib/model.ts` — provider-agnostic model client on the `ai` SDK v7. `resolveModel()` / `isModelConfigured()` select a provider from `RADAR_MODEL_PROVIDER` ∈ {openai, anthropic, groq, google} + the matching `*_API_KEY` (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`), model id from `RADAR_MODEL_NAME` else a per-provider default; returns `null` when unconfigured. `generateStructured<T>({schema, prompt, system?, model?, signal?})` wraps `generateText({output: Output.object({schema})})` (the v7 sanctioned structured-output path; `generateObject` is runtime-deprecated in `ai@7.0.181`) and throws when unresolved.

Callers (both fall back gracefully when unconfigured):
- `lib/outreach.ts:generateOutreach` — draft generation; preserves the `template()` fallback, memo cache, concurrency caps (`active>=2`/`runs>=10`/`used>=2`), email-stripped payload, zod schema, 25s timeout, `RADAR_AGENT_SECRET` gate; injectable `generate` seam for tests.
- `lib/analysis.ts:generate` / `handleAnalysis` — scan analysis; `{summary, priorities}` schema, trust checks, allowance/refund + `withUsage`; 503 gate keyed off `isModelConfigured()`.

Async/trust boundaries: model calls are 25s-aborted; the model payload excludes user email; analysis `handleAnalysis` rejects authorized/cross-site requests. No model call sends email addresses.

## App plane (MCP + API)

- **MCP gateway** `app/mcp/route.ts` — transparent POST-only proxy to the upstream (`MCP_UPSTREAM_URL`, default the Node service); forwards only MCP headers, injects `MCP_GATEWAY_SECRET` as `x-startfund-gateway`, strips hop-by-hop headers. Upstreams: Node `mcp-server/` and Rust `crates/startfund-mcp/` (lockstep tool specs). 11 public + 3 admin tools.
- **OAuth** — Better Auth authorization server (`lib/accounts.ts`, `lib/mcp-oauth-options.ts`); CIMD by default; DCR is fail-closed behind `MCP_ALLOW_DCR==="1"` (`lib/mcp-oauth-options.ts:28`). Discovery `/.well-known/oauth-authorization-server/api/auth`.
- **Funding REST API v1** — `/api/v1/{search,details,recommend,report,updates}`, scoped agency keys; `/api/agent/updates` journal.

## Removed: Eve

Eve (the `eve` dep, `withEve`, `agent/`) previously supplied cron scheduling and an Anthropic-only model wrapper. Phase A replaced both (runner + `lib/model.ts`) and removed Eve; its tool wrappers were thin `defineTool` shims over `lib/` functions, harvested into the Hermes plan before deletion. The Rust crawler (`crates/startfund-crawler/`) is built in CI but not deployed.
