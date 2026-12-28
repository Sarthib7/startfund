# Product Security Profile — Startfund

profile_version: 1.0
last_updated: 2026-12-28
product_slug: startfund

## Stack & deployment
- Next.js 16.4.6 (Turbopack), React 19, TypeScript, better-auth 1.7.29, Kysely + libSQL/Turso (SQLite local fallback), Stripe 23.2.0, x402 v2 (EVM + Solana), MCP Node server (`mcp-server/`).
- Web app deployed on Vercel at `https://startfund.ironvale.llc`; MCP container on Railway (`Dockerfile.mcp-node`, public gateway `mcp.startfund.ironvale.llc`).
- Boot locally: `npm run dev` on port 3100. Local env has no auth/billing secrets, so auth-gated pages redirect and admin sign-in 404s when `RADAR_ADMIN_TOKEN` is unset.
- CI: GitHub Actions `test.yml` (PR + main: npm ci, test, tsc, build) and `render-sources.yml` (schedule + manual, `data-ingest` environment).

## Architecture map (entry points → trust boundaries → sinks)
- Browser → `proxy.ts` (beta-session / account gate, CSP nonce, path allowlist) → Next routes under `app/` and `app/api/`.
- API auth identity: beta HMAC cookie (`lib/beta-auth.ts`), better-auth session cookie (`lib/accounts.ts`), account bearer API keys (`lib/usage.ts`, `lib/billing.ts`), MCP OAuth JWT (`lib/mcp-token.ts`), agency keys (`lib/agency-keys.ts`), operator token/email (`lib/admin.ts`).
- Money: Stripe Checkout/Portal/webhook (`lib/billing.ts`), x402 report (`lib/x402.ts`, `app/api/x402/report/route.ts`).
- Agents: public `/SKILL.md`, `/SKILLS.md`, STDIO MCP (`scripts/mcp.mjs`), HTTP MCP gateway (`mcp-server/`, upstream Node server on Railway), LLM calls (`lib/model.ts`, `lib/analysis.ts`, `lib/outreach.ts`, `lib/briefs.ts`).
- Crawlers/ingest: `lib/company.ts`, `lib/public-crawler.ts`, scripts/CI-rendered pages; outbound validation + DNS pinning.
- Data: Turso in production; local `.radar/startfund.sqlite` fallback. Tables hold accounts, sessions, invites, billing customers/subscriptions, usage, shares, suggestions, feedback.

## Crown jewels (ranked)
1. Stripe live secret key and billing entitlement integrity. 2. User accounts/sessions and invite gate. 3. Turso auth token / database contents (accounts, OAuth tokens, billing, tickets). 4. MCP OAuth signing/keys and gateway/upstream secrets. 5. LLM provider credits and server-side outbound fetch capacity. 6. Public catalog/report output consumed by agents.

## Trust model / assumptions to re-attack when changed
- `proxy.ts` is the single front gate for unauthenticated traffic; API handlers must still authorize when the proxy is bypassed (e.g. `Authorization` header presence, matcher exclusions).
- `usageIdentity` is expected to fail closed on credential-looking headers, not fall to visitor identity.
- Stripe webhooks are the only entitlement source; browser confirm/portal only read.
- MCP upstream trust relies on `MCP_GATEWAY_SECRET`/auth env being set in production.
- Report Markdown is consumed by agents/clients; untrusted titles/URLs must be neutralized at the render boundary.

## Public claims / claim ledger
- "Invite-only beta" (`REGISTRATION_MODE=invite`): CLAIMED at proxy/registration; CONTRADICTED for visitor API routes via V10 (`Authorization: Basic x` bypass).
- "No secrets in git": VERIFIED for tracked files + git history (only placeholders + retired test fixtures); `.env.local` untracked/ignored.
- "Checkout/payment verified in sandbox and live": VERIFIED by handoff; webhook signature/mode/dedupe checks present (`lib/billing.ts:242-283`). Browser confirm/portal unmetered (V11).
- "SSRF-safe outbound fetching": VERIFIED for company/crawler/CIMD paths; link probe path lacks redirect pinning (hypothesis).
- "Reports safe from untrusted titles (V7)": CONTRADICTED (V12).
- "MCP OAuth scopes/issuer/audience enforced": VERIFIED in TS and `mcp-server/auth.mjs`.
- "Prior V1–V8 fixes intact, V9 fixed": VERIFIED by code + targeted tests (`mcp-visitor-cookie`, `report-markdown-escape`, `auth-rate-limit` pass).

## Past findings / regressions
- V1–V9 (2026-12-25) fixed per `audit/V*.md`; V9 code + test verified 2026-12-28. `audit/INDEX.md` updated for V9 status.
- 2026-12-28 run added V10–V19; see `INDEX.md`.
- False positives: see `FALSE-POSITIVES.md` (create on next run if items recur). Not yet created.

## Run log
- 2026-12-28 · main + 4 parallel lanes (auth/access, payments/MCP, injection/LLM, infra/secrets) + local ego-browser UI pass on localhost:3100 · 10 findings (0 critical, 0 high, 4 medium, 6 low) · new V10–V19 · prior V1–V9 no regressions · 12 hypotheses. Fixes opened in PRs #312–#318.
