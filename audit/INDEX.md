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
| [V9](V9.md) | Process-global anonymous visitor cookie collapses quotas | Low | In progress | pending |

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
