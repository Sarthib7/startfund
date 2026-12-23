# Phase 3 — proactive next-open prediction (design plan)

Date: 2026-12-23
Status: PLAN ONLY — not implemented. Phases 1/2 shipped and are reactive only: archive #114 + reopen-on-reappearance #115, `HANDOFF-NEXT.md:41` (* "Needs cadence data the curated catalog lacks"). Provenance: `*` verified from file this session · `‡` inferred/reported.

Owner requirement: the pipeline should *monitor when the next application window opens*, i.e. predict reopening before or as it happens, not merely notice a feed reappearance. Roadmap fit: this is the watch-state primitive Hermes M2 reuses (`docs/superpowers/plans/2026-12-23-hermes-funding-agent.md:37,72`) — build it once in `lib/`, expose later as a tool. Model budget is the owner's ~$30/mo OpenAI key (`HANDOFF-NEXT.md:12`); everything below is sized to single-digit percent of it.

## 1. What "reopening" observably looks like in the data

Machinery today (all `*` from file):
- `listingStatus` is computed per read, never stored: past `deadline` ⇒ "Closed", future `opensAt` ⇒ "Forthcoming", else source status (`lib/domain.ts:191-197`; `ListingStatus` union incl. "Forthcoming" `lib/domain.ts:49,55`; `deadlineNote` field `lib/domain.ts:56`; surfaced only when no hard date via `deadlineSummary` `lib/domain.ts:198-201`).
- Closed/vanished rows archive atomically with the refresh: `closeReason` ∈ {delisted, expired} (`lib/archive.ts:16-26`; schema `lib/database.ts:33`; call site `lib/store.ts:66-70`).
- A returning not-Closed item un-archives and re-signals through **existing** event kinds only — "Newly observed" (item absent from the prior snapshot) or "Deadline changed" (deadline re-appeared) (`lib/archive.ts:30-40`; INSERT `lib/store.ts:84-88`; kind→type map `lib/store.ts:132-138`; journal read path `lib/store.ts:146-174`).
- Feeds hide Closed, so reopening is visible only as reappearance: EU drops Closed rows (`lib/sources.ts:383`), Grants.gov search requests `oppStatuses:"posted"` only (`lib/sources.ts:124`).

The reopen signal that already exists in stored data, unexploited:
1. **New date on the same id** — reactive "Deadline changed" (`lib/store.ts:88`); proactive would mean reading it from prose first.
2. **Status text transitions** — EU status codes map Forthcoming/Open/Closed (`lib/domain.ts:195` via `opensAt` from `lib/sources.ts:99`); the discovery newsroom heuristic already matches "applications are open|opening" and rejects closed-notice prose (`lib/discovery-sources.ts:111,11`).
3. **`deadlineNote` prose** — hand-edited phrases carry the future window: "applications after Nov 1 considered for the next residency" (`lib/programs.ts:14`), "Vercel X 2027 applications are closed" naming the next cycle (`lib/programs.ts:25`), NLnet "Second call closes Jan 3, 2027" cadence (`lib/programs.ts:34-35`), vs. date-free "check official page" (`lib/programs.ts:11,12,17`).
4. **Cadence encoded in titles/constants** — "Y Combinator — Spring 2027" with deadline is a literal constant in source (`lib/sources.ts:396-399`); curated deadlines change only when a human edits the file (`HANDOFF-NEXT.md:41`). EIC rounds are annual by identifier `HORIZON-EIC-(20XX)-ACCELERATOR` (`lib/sources.ts:107`).
5. **Prediction precedent already shipped in code** — `nextNihDue` computes the next standard 01-05/04-05/09-05 NIH window inside a notice's expiry and writes `deadline` + a verify-the-cycle note (`lib/sources.ts:45-54,58-63`). That is exactly a Phase-3 answer, pure heuristic, one program family.

## 2. Options

### A. Heuristic deadline-text parsing (cheap, brittle)
Regex/parse over stored `deadlineNote`/`description`/`title` + the last known closed deadline ⇒ predicted next month (Nov-1→Jan residency; "Spring 2027"→Mar; annual EIC id +1 yr). Zero cost, zero new IO, deterministic, testable; matches the `clip`+marker style of `lib/briefs.ts:28` and `lib/discovery-sources.ts:11,111`. **Cons:** the real corpus mostly says "check official page" with no anchor (`lib/programs.ts:11,12,17`); month arithmetic is guesswork; false precision conflicts with the product's verify-at-source label (`HANDOFF-NEXT.md:19`).

### B. Scheduled re-crawl of archived/closed programs + diff (no model cost)
Watchlist = `opportunity_archive` rows (`lib/database.ts:33`) + curated Closed rows (`lib/programs.ts:25`). Fetch each watched program URL via the existing politeness machine: host lease, robots, per-source request budget, 429 backoff (`lib/scheduled-crawlers.ts:22-59`; budgets passed at `:70,81,116`; ≥5s host spacing at `:55-56`; daily `crawler_state.next_run` throttle at `:48-50`). Diff fetched page text against the archived `data` JSON using discovery's existing markers (`lib/discovery-sources.ts:11,111`). **Cons:** crawl budget inside the single daily cron group (`HANDOFF-NEXT.md:17`; `maxDuration=300` `app/api/cron/crawl-funding/route.ts:4`); accelerator pages are JS-heavy marketing sites — raw HTML may lack the marker ⇒ false negatives; `raw_snapshots` only retain 14 days (`lib/store.ts:27`, `lib/scheduled-crawlers.ts:41`), so the archive JSON, not snapshots, is the durable baseline.

### C. LLM next-window extraction via `generateStructured` (fits briefs, ~cents/run)
Clone the briefs job end-to-end: bounded zod schema (`lib/briefs.ts:8`), untrusted-delimiter system rule (`lib/briefs.ts:29`; `<listing>` wrapping `lib/briefs.ts:39-41`), 30s abort (`lib/briefs.ts:42`), graceful skip when unconfigured (`lib/briefs.ts:47-48`), batched upsert with `model` attribution (`lib/briefs.ts:59`) — the pen-test-reviewed prompt-injection hardening pattern; crawled text is already clipped and length-bounded on entry (EU 4500 chars `lib/sources.ts:111`; German 3500 via `cleanText`). Output schema: `{predictedMonth: /^\d{4}-(0[1-9]|1[0-2])$/|null, confidence: low|medium|high, rationale ≤200 chars}`. **Cons:** for hand-edited curated rows the model only re-reads the constants (`lib/programs.ts`, `lib/sources.ts:396-399`) — no new information exists without B; model guesses are untrusted text and need draft-only, verify-at-source surfacing like briefs.

### Recommendation: layered hybrid — C decides, B confirms, A pre-filters
Per nightly run, capped like briefs (default 5, `lib/briefs.ts:49`): **A** selects candidates from DB-resident text; **C** predicts month for feed-sourced rows whose crawled `description` mentions cadence (Grants.gov/EU/TED carry real synopsis text); **B** re-crawls ≤5 pages/day only for watch rows A+C cannot resolve — chiefly the curated constants, which no stored text will ever refresh. B's confirmation always overrides C's guess.

**Cost estimate (5–20 programs tracked):** A $0* · B $0 model, ≤5 requests/day inside existing lease+budget machinery* · C input ≈700–1000 tok (system + clipped text), output ≤250 tok (schema-bounded); gpt-4.1-mini at $0.40/$1.60 per MTok ‡ ⇒ ≈$0.0007/run ‡. Weekly pass over 20 programs ≈ **$0.06/mo** ‡; worst-case daily 600 calls ≈ **$0.42/mo** ‡ — ≈1.4 % of the ~$30/mo cap. ‡ = remembered pricing; ground with one instrumented briefs run before quoting the owner.

## 3. Data model

**New `reopening_watch` table; do not overload `funding_briefs`.** Distinct populations (briefs select only Open/Rolling/Late, `lib/briefs.ts:21`; watch selects Closed/delisted/date-free-program-link), distinct lifecycles (watch rows get `lastChecked`/status advanced and retired; brief rows are write-once drafts, `lib/briefs.ts:59`), and sharing the `(id,source)` PK (`lib/database.ts:35`) would make one item hold either a brief or a watch, never both.

```sql
CREATE TABLE IF NOT EXISTS reopening_watch (
 id TEXT NOT NULL, source TEXT NOT NULL, programId TEXT, title TEXT NOT NULL, url TEXT NOT NULL,
 status TEXT NOT NULL,          -- candidate|predicted|confirmed|live|stale
 method TEXT NOT NULL,          -- heuristic|recrawl|model (last writer)
 predictedMonth TEXT,           -- 'YYYY-MM' or NULL — never an invented day
 confidence TEXT NOT NULL,      -- low|medium|high
 rationale TEXT NOT NULL,       -- ≤200 chars, untrusted model text
 closedAt TEXT, lastChecked TEXT NOT NULL, model TEXT, updatedAt TEXT NOT NULL,
 PRIMARY KEY(id,source));
CREATE INDEX IF NOT EXISTS reopening_watch_due ON reopening_watch(status,lastChecked);
```
Row shape mirrors `funding_briefs` (`lib/database.ts:35`) + `opportunity_archive` (`lib/database.ts:33` — `closedAt` carries over). Month precision is deliberate: `listingStatus` treats `opensAt` as fact (`lib/domain.ts:195`), so this feature must never write `opportunities`/archive data — the watch table is a pure observation layer, same rule as briefs staying draft-only.

**Where signals surface:** M1–M2 add **no** journal type — genuine reopens keep firing "Newly observed"/"Deadline changed" unchanged (`lib/store.ts:66-68,84-88`); predictions surface via a read API (`/api/reopen-watch`, mirroring the accountOnly `/api/briefs` read, `HANDOFF-NEXT.md:19`) and later the Hermes tool. M3 gates **one** new type: "Next window predicted"→`opportunity.next_open` appended to `updateTypes` (`lib/store.ts:132-138`) + `agentUpdateTypes` (`lib/store.ts:140`), because a prediction is a different epistemic class than an observation and must not masquerade as `opportunity.deadline_changed`.

## 4. Pipeline placement

Fifth concurrent group of `runFullPipeline` (`lib/scheduled-crawlers.ts:171-177`): extend `PipelineDeps` with `reopenWatch?`, add to the `Promise.allSettled` array and result object; the cron route forwards the whole result untouched (`app/api/cron/crawl-funding/route.ts:11`). No new Vercel cron (both Hobby slots used, `HANDOFF-NEXT.md:10,17`). Contract mirrors briefs: model unconfigured ⇒ `{watched:0,skipped:...}`, per-item failures warn and never abort the group (`lib/briefs.ts:48,60`), a throwing group stays isolated (`lib/scheduled-crawlers.ts:172-176`).

## 5. Milestones (each independently shippable)

**M1 — watch table + heuristic candidates (no model, no crawl).** `lib/reopen-watch.ts`: `selectWatchTargets(limit,now)` over `opportunity_archive` + curated Closed/program-link rows whose text matches a NEXT_WINDOW marker set seeded from the actual corpus (`lib/programs.ts:11-25`, `lib/discovery-sources.ts:11,111`); upsert `status='candidate'`, `method='heuristic'`; wire the group into `runFullPipeline`. Failing-first tests (style `tests/briefs.test.ts:1-30` — in-memory DB, seed helpers):
- archive row with "applications after Nov 1 considered for the next residency" ⇒ one `reopening_watch` candidate;
- archive row with only "Varies by track and cohort; check official page" ⇒ no candidate (no date anchor);
- re-run idempotent: row count unchanged and `predicted|confirmed` never downgraded to `candidate`;
- `tests/cron-pipeline.test.ts:11-27` extended to five groups; a throwing `reopenWatch` still isolates (follows the existing "funder boom" case).

**M2 — re-crawl diff for watch pages (still no model).** Refetch ≤5 watched hosts/day via a `crawl()`-shaped worker (reuse lease/budget/robots/daily throttle, `lib/scheduled-crawlers.ts:22-59`) under a distinct `crawler_state` source key per watched URL so "not_due" throttling comes free (`lib/scheduled-crawlers.ts:26-28,48-50`). Page now matches the open markers (`lib/discovery-sources.ts:111`) while the archive row is still Closed ⇒ `status='confirmed'`, `method='recrawl'`, `lastChecked` advances; true feed reappearance retires the row to `live` alongside the existing un-archive (`lib/archive.ts:30-40`). Failing-first tests:
- injectable fake reader returning "Applications are now open for the Spring 2027 cohort" ⇒ row flips to `confirmed`;
- reader returning closed-notice text ⇒ only `lastChecked` moves;
- second call same day does no fetches (throttle), cap of 5 hosts per run enforced on a seeded 12-row table.

**M3 — LLM month prediction + journal type.** `predictNextWindow(target)` via `generateStructured` (`lib/model.ts:66`) with `reopenSchema` (`predictedMonth` regex-or-null, `confidence` enum, rationale ≤200) — system rule extends `BRIEF_SYSTEM` verbatim (`lib/briefs.ts:29`) plus "return null unless the text states or clearly implies a date; never invent dates or links"; runs only on feed-sourced `candidate`/`stale` rows older than ~6 days, ≤3/day; records `model` like briefs (`lib/briefs.ts:59`). First non-null prediction inserts one `signals`/`signal_events` row kind "Next window predicted" after the `updateTypes` extension (`lib/store.ts:132-140`). Failing-first tests (style `tests/briefs.test.ts:60-63`):
- injected fake generator ⇒ `status='predicted'`, `model` recorded, exactly one journal event `type='opportunity.next_open'` visible through `agentUpdates` (`lib/store.ts:174`);
- `modelOff()` ⇒ `{watched:0,skipped:'model not configured'}`, no throw, M1/M2 rows untouched;
- fake returns `predictedMonth:'soon'` ⇒ zod rejects, row stays `candidate`, group still returns clean;
- rationale containing `http://…` never lands in the event `url` — journal guard `httpsUrl` holds (`lib/store.ts:141-146`).

## 6. Least confident decisions

1. **Month-only precision.** If a page states "opens March 3", we under-report; chosen because day-precision guesses poison `opensAt`-based status (`lib/domain.ts:195`). A `predictedDate` gated on `confidence='high'` + quoted evidence is the alternative.
2. **Adding a journal type at all.** `agentUpdates` gives agents a push channel (`lib/store.ts:140,174`), but the journal is documented as an observation stream (`lib/store.ts:66-68`); a model guess arguably belongs only in the read panel. M3's event is the reversible half — drop it if it muddies the feed.
3. **Re-crawling curated rows.** Curated constants are human-edited by design (`lib/sources.ts:396-399`, `lib/programs.ts`) and marketing pages resist static-HTML markers; M2's real value may be feed-sourced archives only, with curated updates staying a human workflow. Probe one YC page before committing.
4. **Default caps (5 rows/run, 3 model calls/day, 6-day recheck).** Chosen to mirror briefs' hardcoded default (`lib/briefs.ts:49`), not measured queue growth. Note drift: `BRIEFS_PER_RUN` is documented as an env knob (`HANDOFF-NEXT.md:19`, `ARCHITECTURE.md:55`) but no `lib/` code reads it (verified by grep) — copy caps as dep params and reconcile the knob separately.
5. **Cost figures.** gpt-4.1-mini token rates are from memory ‡, not the owner's bill; one instrumented briefs run grounds the ≤1.4 %-of-cap claim before it is quoted.
