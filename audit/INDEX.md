# Security Audit Index — 2026-12-25

Scope: full-repo red-team (3 parallel read-only lanes: auth/access-control, SSRF/injection/LLM, frontend/billing/IDOR) plus an earlier CI/supply-chain lane. Each verified finding gets one `V<n>.md` in ADR shape: finding, attack path, evidence, impact, **how it was fixed and why that method**, the regression test that proves it solved, and the fixing PR.

Method note: findings are code-verified (file:line). Anything not confirmed is marked `[INFERRED]`. No live production probes were sent during the audit; fixes were verified by regression tests and, where safe, live behavioral probes.

## Findings

| ID | Title | Severity | Status | Fix PR |
|----|-------|----------|--------|--------|
| [V1](V1.md) | Docker build context leaks secrets; CI actions unpinned; rust.yml over-privileged | Medium | Fixed | [#160](https://github.com/Sarthib7/startfund/pull/160) |
| [V2](V2.md) | Third-party titles stored unsanitized; prompt-delimiter reconstruction | Medium | Fixed | [#161](https://github.com/Sarthib7/startfund/pull/161) |
| [V3](V3.md) | Free paywall bypass via report citations + track-record sources | Medium | Fixed | [#162](https://github.com/Sarthib7/startfund/pull/162) |
| [V4](V4.md) | Raw magic-link endpoint trusts client metadata (invite + credit bypass) | **High** | Fixed | [#163](https://github.com/Sarthib7/startfund/pull/163) |
| [V5](V5.md) | /api/agent/updates bearer gate bypassed by forged JWT | Low-Med | Fixed | [#164](https://github.com/Sarthib7/startfund/pull/164) |
| [V6](V6.md) | Analysis/outreach prompts embed untrusted text without delimiters | Medium | Fixed | [#165](https://github.com/Sarthib7/startfund/pull/165) |
| [V7](V7.md) | Report markdown injectable via untrusted titles/reasons | Low | Fixed | [#166](https://github.com/Sarthib7/startfund/pull/166) |
| [V8](V8.md) | Retired JWKS keys trusted indefinitely; MCP scope not enforced at edge | Medium | Fixed | [#167](https://github.com/Sarthib7/startfund/pull/167) |
| [V9](V9.md) | Process-global anonymous visitor cookie collapses quotas | Low | Fixed | [#169](https://github.com/Sarthib7/startfund/pull/169) |

## Explicitly refuted (checked, not bugs)

- **SSRF bypass:** every outbound fetch (analyze_company, CIMD, crawlers, discovery, structured-data) enforces HTTPS + public-host + DNS pinning. No attacker-controlled-URL bypass.
- **Stored model-output XSS:** all model output renders as React text or escaped email HTML; no HTML/script sink.
- **Billing:** entitlement derives only from webhook-verified Stripe events; downgrade drops to Free immediately; no Pro-without-webhook path.
- **Open redirect (#127):** `accountCallback` already validates `next`.

## Running the proof

```
npx tsc --noEmit
npx tsx --import ./scripts/test-env.mjs --test tests/source-sanitize.test.ts tests/visible-report.test.ts tests/auth-magic-link-path.test.ts tests/agent-updates-auth.test.ts tests/outreach.test.ts tests/report-markdown-escape.test.ts tests/mcp-auth.test.ts tests/mcp-token.test.ts
```

Rust-side changes (V8, V9) are not compilable on this host (cargo broken: libgit2 → missing llhttp dylib, tracked as issue #152); `rust.yml` CI is the compile gate.

## Second audit — 2026-12-28

Scope: HEAD `c8364cd`. Method: 4 parallel read-only subagent lanes (auth/access-control, payments/webhooks/MCP, injection/XSS/LLM, secrets/supply-chain/infra) plus local browser probes with ego-browser against `npm run dev` on port 3100. No production probes; dynamic checks were local only. Findings are code-verified; V10 was reproduced live locally. Lower-confidence items are in [HYPOTHESES.md](HYPOTHESES.md); UI notes are in [UI-ISSUES.md](UI-ISSUES.md); product memory and prior-fix re-checks are in [PROFILE.md](PROFILE.md) and [REGRESSIONS.md](REGRESSIONS.md).

| ID | Title | Severity | Status | Fix PR |
|----|-------|----------|--------|--------|
| [V10](V10.md) | Authorization-header bypass skips the beta gate on visitor API routes | Medium | Fixed | [#312](https://github.com/Sarthib7/startfund/pull/312) |
| [V11](V11.md) | Unmetered billing confirm/portal/claim allow Stripe API hammering | Medium | Fixed | [#312](https://github.com/Sarthib7/startfund/pull/312) |
| [V12](V12.md) | Stored Markdown/HTML injection in funding reports (V7 incomplete) | Medium | Fixed | [#313](https://github.com/Sarthib7/startfund/pull/313) |
| [V13](V13.md) | Magic-link verify route bypasses the Better Auth rate limit | Low | Fixed | [#312](https://github.com/Sarthib7/startfund/pull/312) |
| [V14](V14.md) | Rate-limit network identity collapses to one bucket off Vercel | Low | Fixed | [#312](https://github.com/Sarthib7/startfund/pull/312) |
| [V15](V15.md) | Production MCP image runs as root with mutable tags and full repo context | Medium | Fixed | [#314](https://github.com/Sarthib7/startfund/pull/314) |
| [V16](V16.md) | App lacks HSTS and exposes X-Powered-By | Low | Fixed | [#315](https://github.com/Sarthib7/startfund/pull/315) |
| [V17](V17.md) | Local SQLite fallback has loose permissions and fails open | Low | Fixed | [#317](https://github.com/Sarthib7/startfund/pull/317) |
| [V18](V18.md) | test.yml leaves checkout credentials during PR builds | Low | Fixed | [#316](https://github.com/Sarthib7/startfund/pull/316) |
| [V19](V19.md) | funding-operator lockfile carries 3 high-severity advisories | Low | Fixed | [#318](https://github.com/Sarthib7/startfund/pull/318) |

Prior findings V1-V9: no regressions; V9 verified fixed (code + `tests/mcp-visitor-cookie.test.ts`). V7 was incomplete; V12 completed the remediation. Root `npm audit` and nested `scripts/funding-operator` audit are clean (V19). Fixes merged in PRs #312–#318 on 2026-12-28; main CI green after each merge.

Verification run at 2026-12-28:
```
npx tsx --import ./scripts/test-env.mjs --test tests/mcp-visitor-cookie.test.ts tests/report-markdown-escape.test.ts tests/auth-rate-limit.test.ts
```
5/5 passed (the V7 and rate-limit tests do not cover the gaps in V12/V13).
