# Handoff: MCP-first program state (2026-12-07, updated 14:23 UTC)

## State source

Claims are tagged. VERIFIED means checked in this session. REPORTED means the
prior session, user handoff, or reviewer subagent verified it, but this session
has not repeated the check.

## Current state

1. VERIFIED: `main` is at merge commit `89a01b8` for PR #91. The local tree
   was clean before the M2 documentation branch started.
2. REPORTED: PRs #79 through #90 are merged. PR #91 merged the Rust crawler
   anti-bot-interstitial guard.
3. REPORTED: merged M1 passed final local gates at `27bf8ce`: clippy passed,
   the release build passed, 25 Rust tests passed, 321 TypeScript tests passed,
   and `npx tsc --noEmit` exited 0.
4. REPORTED: the crawler cron ran inside the Hobby-plan 03:00 UTC hour. Turso
   rows and crawler state showed a real batch at about 03:35 UTC. Vercel runtime
   logs were outside Hobby-plan retention, so database side effects were the
   evidence.
5. REPORTED: the MassChallenge 180-byte capture was a SiteGround captcha
   interstitial. PR #91 made the Rust crawler reject that interstitial as a
   failed fetch. Production then captured a 15,999-byte MassChallenge body and
   updated Turso state.
6. REPORTED: Railway project `startfund-mcp`, environment `production`, has
   services `mcp`, `mcp-rust`, and `crawler` in `SUCCESS` state.
7. VERIFIED from the M2 plan evidence: `mcp` and `mcp-rust` have the same
   public values for `MCP_RESOURCE_URL`, `OAUTH_AUDIENCE`, `OAUTH_ISSUER`, and
   `STARTFUND_URL`. Neither service lists `MCP_ADMIN_TOKEN`.
8. REPORTED: `mcp-rust` is live at
   `https://mcp-rust-production.up.railway.app`. Live `/health` keys are exactly
   `ok` and `tools`; `tools` has length 14. The public M0 harness reported 6
   passed and 0 failed.
9. REPORTED: the live M1 shadow comparison covered only six unauthenticated
   cases. It reported one direct-service metadata difference:
   `dpop_signing_alg_values_supported`. Authenticated shadow cases did not run
   because user and admin tokens were unavailable.
10. VERIFIED: production traffic did not move. Vercel production does not list
    `MCP_UPSTREAM_URL`, so `app/mcp/route.ts` uses the Node default upstream.
11. VERIFIED: `lib/mcp-oauth-options.ts:17` sets DCR registration scopes to
    only `mcp:tools`. `docs/connect-chatgpt.md:106` records that such a client
    cannot request `offline_access`. OAuth refresh readiness is therefore a
    cutover blocker.
12. VERIFIED: the Rust MCP service uses stateless JSON responses. Evidence:
    `with_legacy_session_mode(false)` and `with_json_response(true)` at
    `crates/startfund-mcp/src/main.rs:94-98`.
13. VERIFIED: the first review subagent failed before startup with
    `Permission denied: no API providers are available`. A retry with the
    general profile completed a read-only review. Its findings are applied in
    the M2 plan.
14. REPORTED: GitHub Actions does not run because the account has a billing or
    spending-limit failure. Local verification is the current merge gate.

## Immediate queue

1. Review `docs/superpowers/plans/2026-12-07-m2-rust-mcp-cutover.md`.
2. Implement M2-1: OAuth client identity, refresh scope readiness, and the
   token helper script.
3. Implement M2-2: authenticated shadow matrix, required write fixture, and
   cleanup runbook.
4. Implement M2-3: smoke/probe script before any production traffic move.

Approved M2 decisions on 2026-12-07: use the current stateless POST-only
streamable HTTP contract for cutover, defer sessions and server-initiated SSE,
and gate the public app metadata surface rather than direct upstream metadata.

Do not cut over production traffic until the plan's authenticated matrix,
write gate, host matrix, probe script, and preview rehearsal pass.

## Later product work

The user wants a later redesign of `https://startfund.ironvale.llc/` using the
Omarchy design system they pasted in chat. Key constraints: light-first,
minimal, Geist Variable for UI, JetBrains Mono Variable for code, 4px spacing
grid, no backdrop blur, no arbitrary spacing or radius, and support for light
and dark themes. The user also pointed to
`https://www.rootdata.com/fundraising` as a useful product reference. VERIFIED
from the public page: it uses dense funding-round tables with investor,
amount, date, ecosystem, region, round, and tag filters. Use RootData as a
data-density reference, not as the visual design system.

## Key references

- Architecture spec:
  `docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md`
- M0/M1 plan:
  `docs/superpowers/plans/2026-12-06-m0-contract-freeze-m1-rust-parity.md`
- M2 cutover plan:
  `docs/superpowers/plans/2026-12-07-m2-rust-mcp-cutover.md`
- Shadow script: `tests/mcp-contract/shadow.mjs`
- Rust shadow service: `https://mcp-rust-production.up.railway.app`
- Node direct service: `https://mcp-production-e2dfd411.up.railway.app`
- Public gateway: `https://startfund.ironvale.llc/mcp`

## Operating rules carried forward

- Run `npx tsc --noEmit` and relevant tests locally before pushing.
- Never merge on red.
- Use small PRs, one feature or fix at a time.
- Ask before any deploy, push, Railway mutation, Vercel mutation, or database
  mutation.
- Do not move production traffic without explicit approval.
