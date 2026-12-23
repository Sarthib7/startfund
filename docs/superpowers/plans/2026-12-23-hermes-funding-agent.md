# Hermes funding agent — design plan (Phase B)

Date: 2026-12-23
Status: PLAN ONLY — not implemented. Phase A (Eve-free pipeline: `lib/model.ts` + `scripts/agent-runner.ts` + Eve removal) lands first; this is the later "full-fledged agent" the owner asked for.

## Goal

Replace the dormant Eve agent scaffolding with **Hermes**, a full-fledged funding-domain agent: an autonomous loop that researches, monitors, and drafts over the Startfund catalog, refined toward funding work, running on a pluggable model key (any provider) and deployed as its own service.

This is the "later we'll have a Hermes instance agent working on it" track. Phase A keeps the pipeline running as a plain cron job; Hermes is the agentic upgrade on top of the same `lib/` primitives.

## Why not just keep Eve

The Eve agent (`agent/agent.ts`, `agent/tools/*`, `agent/channels/eve.ts`) had **no `app/` or `lib/` caller** — verified by grep. Its only live uses were two bounded structured generations (`lib/outreach.ts`, `lib/analysis.ts`) and two cron schedules. Phase A replaces both with `lib/model.ts` (pluggable key) and `scripts/agent-runner.ts` (plain cron), so Eve is removed. Hermes is built fresh on the `ai` SDK + the existing `lib/` functions, not on Eve.

## Architecture (proposed)

```
triggers (cron / MCP / chat / webhook)
        │
        ▼
   Hermes agent loop  ── model via lib/model.ts (any provider key)
        │  plans, calls tools, observes, repeats (bounded steps + token budget)
        ▼
   funding tools  ── thin wrappers over lib/ (inventory below)
        │
        ▼
   Turso DB  +  external sources (read-only fetch)
        │
        ▼
   memory / state store (run logs, watched items, draft history) — TBD
```

- **Runtime:** a real agent loop (plan → tool call → observe → repeat) with bounded tool steps + a token budget, mirroring the guardrails Eve's `fundingModel` had (`maxToolSteps`, output-token cap, structured-reply forcing for analysis). Build on the `ai` SDK (`generateText` with `tools`, or `streamText`), provider chosen by `lib/model.ts`.
- **Model:** `lib/model.ts` (Phase A) — `RADAR_MODEL_PROVIDER` + matching `*_API_KEY` + `RADAR_MODEL_NAME`. Hermes inherits "plug in any key."
- **Tools:** the `lib/` functions, re-exposed as `ai`-SDK tools. Inventory harvested from `agent/tools/*` below (descriptions + schemas preserved; logic already in `lib/`).
- **Memory/state:** TBD — candidate: a `hermes_runs` / `hermes_memory` table in Turso (run logs, watched-opportunity state, draft cache). Reuses the `opportunity_archive` (PR #114) + reopen detection (PR #115) for "watch closed programs for reopening."
- **Triggers:** cron (the runner can invoke a Hermes job), MCP (the existing MCP server could expose Hermes as a tool), and/or a chat surface. TBD.
- **Deploy:** its own service (Railway/Fly), like the runner. Independent of Vercel/Eve.

## Tool inventory (harvested from `agent/tools/*` before Eve removal)

All ten are thin wrappers; the logic lives in `lib/`. Hermes reuses the `lib/` target directly.

| Tool | Description (verbatim) | Input schema | `lib/` target |
| --- | --- | --- | --- |
| `recommend` | Rank funding opportunities and return a project funding check for a confirmed profile. Ranges are estimates from public data, not financial advice. Historical awards are not open funding. | `profileSchema` | `completedRadar(profile,"agent")` (`lib/store`) |
| `funder_directory` | Search the tracked directory of VC firms, accelerators and grant programs by region, focus topic, kind or status. Returns HQ country, markets, focus topics, stages, published amounts, intake cadence, active/closed status, SEC IAPD facts with evidence links. Registration describes the adviser entity; not an endorsement or proof of activity. | `{region?: ISO2, topic?: ≤80, kind?: VC\|Accelerator\|Grant, status?: Active\|Inactive\|Unknown, limit?: 1–40}` | `listFunders(input)` (`lib/funders`) |
| `funding_catalog` | Search Startfund's public funding catalog for open opportunities, sourced historical awards, accelerator batches, and Form D filing signals. A filing is not an endorsement or investment check. | `catalogInput` | `catalog({...input, limit:min(limit??10,10)})` (`lib/store`) |
| `funding_report` | Return a funding report for a confirmed profile: shortlisted grants/accelerators/investors, published amount each, per-currency ranges with basis, totals, source citations. Amounts are estimates, not advice; a missing amount stays null. | `{profile: profileSchema, query?: ≤160, kind?: kinds, region?: len2}` | `fundingReport(input)` (`lib/funding-report`) |
| `analyze_company` | Read a public company website when its robots rules allow. Return inferred, unconfirmed profile details. | `{company: 1–240}` | `analyzeCompany(company)` (`lib/company`) |
| `builder_bundle` | Find official startup credits, free APIs and dev tools; review each item's eligibility and caps. | `{profile?: profileSchema}` | `builderBundle(profile)` (`lib/store`) |
| `accelerators` | Read cached opportunities or signals from Accelerator directory. | `{}` | `sourceRows("Accelerator directory")` (slice 8) |
| `eu_grants` | Read cached opportunities or signals from EU Funding & Tenders. | `{}` | `sourceRows("EU Funding & Tenders")` (slice 8) |
| `us_grants` | Read cached opportunities or signals from Grants.gov. | `{}` | `sourceRows("Grants.gov")` (slice 8) |
| `founder_signals` | Read cached opportunities or signals from Hacker News. | `{}` | `sourceRows("Hacker News")` (slice 8) |

Schemas reuse `profileSchema` (`lib/domain`), `catalogInput` (`lib/catalog-input`), `kinds` (`lib/domain`). Hermes tool definitions re-import these — no logic is re-implemented.

## Open design decisions (resolve before building Hermes)

1. **Runtime:** raw `ai` SDK agent loop vs a thin framework. Lean raw `ai` SDK (already a dep) to avoid another Eve-style dependency.
2. **Memory/state schema:** what Hermes persists across runs (watched items, draft history, run logs) and where (new Turso tables).
3. **Triggers:** which of cron / MCP tool / chat surface Hermes exposes first.
4. **Autonomy bounds:** tool-step cap, token budget, human-in-the-loop gates for any write/outreach send.
5. **Relation to MCP:** does Hermes become an MCP tool itself, or stay an internal agent?

## Milestones

- **M0 (Phase A, in flight):** Eve-free pipeline — `lib/model.ts`, `scripts/agent-runner.ts`, Eve removed. Prerequisite for Hermes.
- **M1:** Hermes core loop + the 10 tools (re-wrapped on `ai` SDK) + bounded autonomy; single-shot "research a profile → report" task; offline tests with a fake model.
- **M2:** memory/state (watched items + reopen detection from PR #114/#115) + a cron trigger via the runner.
- **M3:** expose Hermes (MCP tool and/or chat surface) + deploy as its own service.

## Least confident decisions

1. **Raw `ai` SDK loop vs a framework** — a hand-rolled loop is simpler and dependency-light, but reinvents planning/retry/memory plumbing a framework provides; the right call depends on how agentic Hermes needs to be.
2. **Memory in Turso vs a dedicated store** — Turso keeps one datastore, but agent run-state may want a different shape/retention.
3. **Whether Hermes should send outreach autonomously** — draft generation is safe; any autonomous send needs a hard human gate. Default to draft-only.
4. **First trigger** — cron is lowest-risk; an MCP/chat surface is higher-value but larger surface. Probably cron first.
