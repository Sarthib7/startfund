# Handoff: MCP-first program state (2026-12-06, updated 22:15 UTC)

## State source

Claims are tagged. VERIFIED means checked in this session. REPORTED means the
prior session or user handoff verified it, but this session has not repeated
the check.

## Current verified state

1. VERIFIED: `origin/main` contains PRs #70 through #77. Current head is
   `a90d4e1 Read production Turso env variable names (#77)`. Local `main`
   matched `origin/main` before the scan-fast-path branch. `.agents/` is
   local tooling state and is ignored by PR #73.
2. REPORTED: the funnel is open. Strangers can sign up with email.
3. REPORTED: auth rate limiting is live. The 6th magic-link request inside
   10 minutes receives HTTP 429.
4. REPORTED: dynamic client registration is enabled.
5. REPORTED: 14 MCP tools are deployed.
6. VERIFIED locally and REPORTED live: the TypeScript crawler cron is wired at
   `/api/cron/crawl-funding` with schedule `0 3 * * *` in `vercel.json`.
   The first real scheduled run is due at 2026-12-07 03:00 UTC. At
   2026-12-06 21:50 UTC it had not run yet. Confirm it in Vercel logs after
   that time.
7. REPORTED: Vercel CLI redacts secret-type environment variables in pulls as
   `[SENSITIVE]`. Do not spend time trying to manually invoke the cron with a
   pulled bearer secret.
8. REPORTED: the Rust crawler is deployed on Railway in project
   `startfund-mcp`, service `crawler`, environment `production`. It writes
   `raw_snapshots` for 7 sources with `-rust` suffixed source names. Rows were
   verified in production Turso in the prior session.
9. The `-rust` suffix is deliberate. It prevents watermark collision with the
   TypeScript cron in the shared `crawler_state` table. Never run both
   systems on the same source names.
10. REPORTED: `turso` CLI is authenticated. `railway` CLI is authenticated.
    Railway link state is per-directory.
11. REPORTED: the MassChallenge feed captured only 180 bytes. This anomaly is
    uninvestigated.

## Superseded stale items

- Dynamic client registration is enabled. The old "registration disabled"
  blocker is removed.
- The current verified state says strangers sign up with email. The old
  `invalid_link` signup regression note is not an active blocker. Reopen it
  only after a fresh reproduction.
- The spec and plan are tracked in git.
- PRs #70 through #77 are merged. Do not treat them as open work.

## Immediate queue

1. After 2026-12-07 03:00 UTC, confirm the `/api/cron/crawl-funding` run in
   Vercel logs. Do not manually invoke it with pulled secrets.
2. Review and merge the scan-fast-path branch. VERIFIED locally: scans and
   funding reports read stored catalog/evidence rows without calling `fetch`;
   the scheduled crawler owns catalog and evidence refresh. The initial red
   test recorded 22 scan-time fetches. VERIFIED locally: `npx tsc --noEmit`
   exited 0 and `npm test` reported 320 passed, 0 failed, 0 skipped.
3. Investigate the MassChallenge 180-byte capture anomaly.
4. Continue with M1, the Rust MCP parity server.

## Key references

- Spec: `docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md`
- Plan: `docs/superpowers/plans/2026-12-06-m0-contract-freeze-m1-rust-parity.md`
- Vercel cron config: `vercel.json`
- Rust crawler Railway target: project `startfund-mcp`, service `crawler`,
  environment `production`

## Operating rules carried forward

- Run `npx tsc --noEmit` and relevant tests locally before pushing.
- Never merge on red.
- Use small PRs, one feature or fix at a time.
- Ask before any deploy.
