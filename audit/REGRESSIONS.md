# Regression checks — prior findings

Re-run on every audit. Each item names the probe and the current status at 2026-12-28.

- **V1** Docker/CI hardening: `.dockerignore` excludes `.env*`, `.git`, `.vercel`, `.radar`, `.output`, `.agents`, `.superstack`; actions pinned by 40-hex SHA; `rust.yml` deleted. `Dockerfile.mcp-node` (added later) is weaker — see V15. Status: intact for V1, new gap V15.
- **V2** Source title sanitization: `lib/sources.ts:42-45,129-132,139-141`, `lib/structured-data.ts:17`, `lib/discovery-sources.ts:18-19`. Test: `tests/source-sanitize.test.ts`. Status: intact.
- **V3** Paywall bypass via citations: `lib/visibility.ts`, `tests/visible-report.test.ts`. Status: intact (lane 3).
- **V4** Raw magic-link metadata trust: raw paths disabled (`lib/accounts.ts:182`), hook + DB trigger enforce invite/registration (`lib/accounts.ts:185-196`, `lib/account-schema.ts:14-29`); `/api/auth/redeem` returns 410. New sibling gap: verify route rate limit unreachable (V13). Status: V4 intact.
- **V5** `/api/agent/updates` forged JWT: route uses `bearerOnly:true` (`app/api/agent/updates/route.ts:12-13`), `usageIdentity` rejects unverifiable JWT-shaped bearers when `bearerOnly`. Test: `tests/agent-updates-auth.test.ts`. Status: intact. New sibling: V10 on visitor-capable routes.
- **V6** Prompt delimiters: analysis/briefs escape case-insensitively; outreach still case-sensitive (hypothesis 6). Status: mostly intact.
- **V7** Report Markdown escaping: brackets/newlines escaped; raw HTML in labels and raw link destinations remain — V12. Test `tests/report-markdown-escape.test.ts` passes but is incomplete. Status: incomplete.
- **V8** Retired JWKS / MCP scope: atomic JWKS replace, alg/iss/aud/exp/scope enforced (`lib/mcp-token.ts:122-154,165-189`, `mcp-server/auth.mjs:103-131,172`). Status: intact.
- **V9** Per-session visitor cookie: `mcp-server/server.mjs:15-30` Map keyed by session id with LRU cap; `scripts/mcp.mjs` single-user stdio only. Test: `tests/mcp-visitor-cookie.test.ts` (3/3 pass 2026-12-28). `audit/INDEX.md` row corrected to Fixed.
