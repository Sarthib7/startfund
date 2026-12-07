# Handoff: MCP-first program state (2026-12-07, updated 00:21 UTC)

## State source

Claims are tagged. VERIFIED means checked in this session. REPORTED means the
prior session or user handoff verified it, but this session has not repeated
the check.

## Current verified state

1. VERIFIED: `origin/main` head is `a0b6524 Read scans from the precomputed
   catalog (#78)`. PR #78 is merged. The scan fast path is on `main`.
2. VERIFIED: the M1 Rust stack is open as nine stacked PRs:
   - #79 `m1-rust-mcp-scaffold` -> `main`
   - #80 `m1-rust-mcp-auth` -> `m1-rust-mcp-scaffold`
   - #81 `m1-rust-mcp-json` -> `m1-rust-mcp-auth`
   - #82 `m1-rust-mcp-upstream` -> `m1-rust-mcp-json`
   - #83 `m1-rust-mcp-tools` -> `m1-rust-mcp-upstream`
   - #84 `m1-rust-mcp-http` -> `m1-rust-mcp-tools`
   - #85 `m1-rust-mcp-docker` -> `m1-rust-mcp-http`
   - #86 `m1-rust-mcp-health` -> `m1-rust-mcp-docker`
   - #87 `m1-rust-mcp-shadow` -> `m1-rust-mcp-health`
3. REPORTED: GitHub Actions does not run because the account has a billing or
   spending-limit failure. Local verification is the current gate.
4. VERIFIED: PR #84 local gates passed. Evidence: 25 Rust tests passed,
   321 TypeScript tests passed, `npx tsc --noEmit` exited 0, clippy passed,
   and the M0 harness reported 6 passed and 0 failed.
5. VERIFIED: PR #84 mutation proof failed red with `MUTATION_STATUS=101`
   when auth bypass was forced.
6. VERIFIED: PR #85 built a static Docker image of `15.2MB`. The local
   container passed the M0 harness with 6 passed and 0 failed.
7. VERIFIED: Railway project `startfund-mcp`, environment `production`, has a
   new service `mcp-rust`. Its status was `SUCCESS` after deployment.
8. VERIFIED: `mcp-rust` is public at
   `https://mcp-rust-production.up.railway.app`.
9. VERIFIED: the deployed Rust service health response before PR #86 had
   `ok=true`, 14 tools, `auth=oauth`, and `upstreamAuth=user-token`.
10. VERIFIED: the public M0 harness against
    `https://mcp-rust-production.up.railway.app/mcp` reported 6 passed and 0
    failed.
11. VERIFIED: the live shadow comparison reported 6 cases green with one
    documented difference. The difference is
    `$.body.dpop_signing_alg_values_supported`: the direct Node upstream omits
    it, while Rust serves the production app-domain field pinned by the golden
    harness.
12. VERIFIED: the shadow negative control failed all 6 cases with
    `MUTATION_STATUS=1` when pointed at a mismatched mock.
13. IMPORTANT: the currently deployed `mcp-rust` image was built before PR
    #86. It does not include the `/health` hardening commit. PR #86 removes
    public exposure of `upstream`, `hasKey`, `auth`, `adminAuth`, and
    `upstreamAuth`. Red proof showed those keys before the fix. Green proof
    left only `ok` and `tools`.
14. VERIFIED: PR #86 local gates passed. Evidence: 25 Rust tests passed,
    321 TypeScript tests passed, `npx tsc --noEmit` exited 0, and clippy
    passed.
15. VERIFIED: production traffic did not move. The app gateway still points
    to the Node service.
16. REPORTED: the funnel is open. Strangers can sign up with email. Auth rate
    limiting is live. Dynamic client registration is enabled.
17. VERIFIED locally and REPORTED live: the TypeScript crawler cron is wired
    at `/api/cron/crawl-funding` with schedule `0 3 * * *` in `vercel.json`.
    At 2026-12-07 00:21 UTC, the first real scheduled run was still not due.
    Confirm it in Vercel logs after 2026-12-07 03:00 UTC.
18. REPORTED: Vercel CLI redacts secret-type environment variables in pulls as
    `[SENSITIVE]`. Do not manually invoke the cron with a pulled bearer
    secret.
19. REPORTED: the Rust crawler is deployed on Railway in project
    `startfund-mcp`, service `crawler`, environment `production`. It writes
    `raw_snapshots` for 7 sources with `-rust` suffixed source names.
20. The `-rust` suffix is deliberate. It prevents watermark collision with the
    TypeScript cron in the shared `crawler_state` table. Never run both
    systems on the same source names.
21. REPORTED: the MassChallenge feed captured only 180 bytes. This anomaly is
    uninvestigated.

## Immediate queue

1. Review or merge the M1 stack in order, starting with #79. GitHub Actions is
   not available, so use the local evidence recorded in each PR body.
2. After approval, redeploy `mcp-rust` from a commit that includes PR #86.
   Then rerun the public M0 harness and `tests/mcp-contract/shadow.mjs`.
3. After 2026-12-07 03:00 UTC, confirm the `/api/cron/crawl-funding` run in
   Vercel logs. Do not manually invoke it with pulled secrets.
4. Investigate the MassChallenge 180-byte capture anomaly.
5. Do not cut over production traffic. Cutover is M2 and needs its own plan.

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
