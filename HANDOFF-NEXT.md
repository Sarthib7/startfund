# Handoff: MCP-first program state (2026-12-07, updated 01:11 UTC)

## State source

Claims are tagged. VERIFIED means checked in this session. REPORTED means the
prior session or user handoff verified it, but this session has not repeated
the check.

## Current verified state

1. VERIFIED: PRs #79 through #89 are merged. No implementation PRs remain
   open. The final implementation merge sequence ended at `27bf8ce`; PR #89
   then merged the corrected handoff as a documentation-only commit.
2. VERIFIED: merged `main` passed final local gates at `27bf8ce`. Evidence:
   clippy passed, the release build passed, 25 Rust tests passed, 321
   TypeScript tests passed, and `npx tsc --noEmit` exited 0.
3. VERIFIED: the automatic Vercel production deployment for PR #89,
   `startfund-9cgvm142i-teleshops-projects.vercel.app`, reached `Ready`.
   `https://startfund.ironvale.llc/` returned HTTP 200. Earlier,
   `GET /mcp` returned HTTP 405, which is the pinned method response.
4. VERIFIED: Railway project `startfund-mcp`, environment `production`, has
   service `mcp-rust` in `SUCCESS` state at
   `https://mcp-rust-production.up.railway.app`.
5. VERIFIED: `mcp-rust` was redeployed from commit `acded2a`, which includes
   `/health` hardening. Live `/health` keys are exactly `ok` and `tools`;
   `tools` has length 14.
6. VERIFIED: after that redeploy, the public M0 harness against
   `https://mcp-rust-production.up.railway.app/mcp` reported 6 passed and 0
   failed.
7. VERIFIED: the live shadow comparison reported 6 cases green with one
   documented difference. The difference is
   `$.body.dpop_signing_alg_values_supported`: the direct Node upstream omits
   it, while Rust serves the production app-domain field pinned by the golden
   harness.
8. VERIFIED: the shadow negative control failed all 6 cases with
   `MUTATION_STATUS=1` when pointed at a mismatched mock.
9. VERIFIED: production traffic did not move. The app gateway still points
   to the Node service.
10. LIMITATION: the shadow run used only the six unauthenticated golden cases.
    `MCP_CONTRACT_TOKEN` and `MCP_CONTRACT_ADMIN_TOKEN` were not available, so
    authenticated live shadow cases did not run. Rust unit tests cover auth,
    tool visibility, and upstream request shapes locally.
11. REPORTED: GitHub Actions does not run because the account has a billing or
    spending-limit failure. Local verification is the current gate.
12. REPORTED: the funnel is open. Strangers can sign up with email. Auth rate
    limiting is live. Dynamic client registration is enabled.
13. VERIFIED locally and REPORTED live: the TypeScript crawler cron is wired
    at `/api/cron/crawl-funding` with schedule `0 3 * * *` in `vercel.json`.
    Confirm it in Vercel logs after 2026-12-07 03:00 UTC.
14. REPORTED: Vercel CLI redacts secret-type environment variables in pulls as
    `[SENSITIVE]`. Do not manually invoke the cron with a pulled bearer
    secret.
15. REPORTED: the Rust crawler is deployed on Railway in project
    `startfund-mcp`, service `crawler`, environment `production`. It writes
    `raw_snapshots` for 7 sources with `-rust` suffixed source names.
16. The `-rust` suffix is deliberate. It prevents watermark collision with the
    TypeScript cron in the shared `crawler_state` table. Never run both
    systems on the same source names.
17. REPORTED: the MassChallenge feed captured only 180 bytes. This anomaly is
    uninvestigated.

## Immediate queue

1. After 2026-12-07 03:00 UTC, confirm the `/api/cron/crawl-funding` run in
   Vercel logs. Do not manually invoke it with pulled secrets.
2. Investigate the MassChallenge 180-byte capture anomaly.
3. Write the M2 cutover plan. Include an authenticated shadow matrix before
   any traffic move. Do not cut over production traffic in M1.

## Key references

- Spec: `docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md`
- Plan: `docs/superpowers/plans/2026-12-06-m0-contract-freeze-m1-rust-parity.md`
- Shadow script: `tests/mcp-contract/shadow.mjs`
- Rust shadow service: `https://mcp-rust-production.up.railway.app`
- Node direct service: `https://mcp-production-e2dfd411.up.railway.app`
- Public gateway: `https://startfund.ironvale.llc/mcp`

## Operating rules carried forward

- Run `npx tsc --noEmit` and relevant tests locally before pushing.
- Never merge on red.
- Use small PRs, one feature or fix at a time.
- Ask before any deploy.
- Do not move production traffic in M1.
