# Handoff: MCP-first program state (2026-12-06)

## Verified today, all live evidence

1. Funnel OPEN: REGISTRATION_MODE=open deployed. Full stranger journey verified
   end to end with disposable inbox (mail.tm): signup -> magic link -> confirm
   -> /app session. Account creation works with email alone.
2. Rate limiting LIVE: PR #68 merged. 5x200 then 429 on 6th magic-link request.
   Memory storage; distributed-abuse residual documented in commit.
3. MCP surface live: 14 tools on Railway container, auth behavior correct on
   15+ black-box probes. /health leaks auth posture (LOW) -> hardening req in spec.
4. NEW BLOCKER: dynamic client registration DISABLED at
   /api/auth/oauth2/register ("Client registration is disabled"). Server relies
   on client_id_metadata_document path. UNTESTED whether Claude/ChatGPT/
   Inspector complete OAuth against this. Directly on the agent-connect path.
5. server-everything probe validated B2 design shapes: progressToken/_meta
   progress notifications, resource templates, prompts. rmcp has elicitation +
   progress support (examples verified).

## Open work, priority order

1. Test MCP OAuth consent flow as real user (needs: fresh login session +
   client_id_metadata_document hosted somewhere public, OR test in Claude.ai
   directly). Answer the registration-disabled question for major hosts.
2. Stale copy PR: post-submit message still says "you are on the list";
   skill.ts:66 says no self-serve signup; homepage says "Apply for the beta".
3. Database-backed rate limiting if abuse appears.
4. M0 contract freeze harness (plan written) then M1 Rust parity server.
5. OpenAEO baseline audit (parallel measurement).
6. B2 then B1 per spec; registry listings after.

## Key facts

- Spec: docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md
- Plan: docs/superpowers/plans/2026-12-06-m0-contract-freeze-m1-rust-parity.md
- Vercel: CLI authed as sarthib7, project linked, scope teleshops-projects
- Railway: CLI linked to startfund-mcp/mcp, deploys via `railway up` from mcp-server/
- Branch devin/auth-rate-limiting merged; devin/mcp-write-surface can be cleaned up
- Spec+plan docs UNTRACKED, need committing

## CRITICAL UNRESOLVED (2026-12-06 late): possible signup regression

While testing the OAuth consent flow end to end: magic-link verify failed
twice with /login?error=invalid_link for a brand-new email (sfoauth8631@...
mail.tm). Links were extracted correctly (token intact, newest message used,
ordering verified). The SAME technique succeeded for account creation earlier
the same day (sfnew6621), so something changed in between or the behavior is
nondeterministic. Candidates: (a) registration-row logic broken in open mode
for some paths, (b) side effect of the rate-limit deploy, (c) harness artifact
not yet identified. NOT DETERMINED. First task next session: reproduce with
two fresh emails, one through pure curl, one through browser, and pin down
which layer invalidates the token. If real, signup is broken in production
right now and this outranks everything.

OAuth consent flow status: consent screen never reached because login never
completed. Discovered en route: authorize requests must not exceed the
client's registered scopes (openid+profile rejected with invalid_scope,
mcp:tools alone accepted); the login redirect carries a signed authorize URL
(sig/exp params), correct design. DCR client + PKCE + listener harness lives
in /tmp on the dev machine (ephemeral, rebuild in minutes).

## Rust crawler decision (2026-12-06, researched)

USE: spider crate (spider-rs/spider, MIT, v2.x — pin version >=7 days old at
build time). Feature-verified against lib/public-crawler.ts requirements:
robots.txt incl. crawl-delay, per-host delay, budgets, concurrency, streaming
subscribe, custom UA. Upgrades: smart Chrome rendering for JS-built funding
sites (TS crawler is HTML-only today), WARC output option. Simplification:
per-host lease machinery becomes unnecessary in a single-process Rust crawler
— delete, do not port. Design: two modes — depth-0 fetches for known sources,
full link-following only for discovery sources. We still write: watermark
scheduling (trivial), Turso snapshot writes via libsql crate, service wrapper.
Extraction stays TS through the Turso contract per spec.
