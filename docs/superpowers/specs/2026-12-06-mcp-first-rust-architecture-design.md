# MCP-first architecture: Rust migration, ingestion pipeline, protocol depth

Date: 2026-12-06
Status: active; M0 and M1 implementation completed 2026-12-07
Brainstormed with: superpowers:brainstorming, architectural path

## 1. Intent

Startfund becomes an MCP-first product. The MCP server is the product surface;
the web app is one client among others. The center of gravity is distribution:
agents must be able to find the server, connect with minimum friction, and get
value inside the first minute. Both customer types matter with no ranking:
humans inside agent hosts (Claude, ChatGPT, VS Code) and autonomous machine
agents.

This spec covers the protocol-depth flagship program (phase B) and the platform
it stands on. Distribution execution (funnel opening, registry listings, AEO)
is phase A and follows after. Machine payments (x402/MPP) slot last.

Decisions already made with the user:

- Protocol depth first, then distribution. B2 (surface completeness) before
  B1 (MCP Apps UI).
- The MCP server is rewritten in Rust on the official `rmcp` SDK.
- The crawl transport layer is ported to Rust in parallel, not later.
- The product API (auth, billing, metering, extraction, ranking) stays
  TypeScript. No rewrite of working product logic.

## 2. Current state, verified in this session

- The remote MCP server (`mcp-server/`, Node, Railway container) is a minimal
  JSON-RPC responder: POST in, response out. It has no sessions, no SSE
  streams, no server-initiated messages. It is not the full streamable-HTTP
  transport.
- Auth is a 218-line resource-server gate (`mcp-server/auth.mjs`): OIDC
  discovery, JWKS key cache (10 min TTL, one refetch on unknown kid), RS256 and
  ES256 verification, timing-safe secret compare. Credential precedence:
  OAuth, then admin token, then shared secret, then open.
- The Vercel gateway (`app/mcp/route.ts`) is a transparent forwarder. It reads
  `MCP_UPSTREAM_URL` per request and carries only MCP headers plus forwarded
  host and proto.
- VERIFIED live: the deployed container serves 9 tools. It is missing
  `get_account_state` (merged in PR #57) and the 4 write tools (merged in
  PR #65). Main has 11 public plus 3 operator tools, 14 total.
- Crawler infrastructure exists in TypeScript: robots-aware public crawler,
  per-host leases, watermarks, raw snapshots with 14-day retention, evidence
  ingestion, discovery sources. Entry points exist
  (`runKnownFundingCrawlers`, `runFundingOutcomes`) but `vercel.json` wires
  only one cron (premium delivery). Crawling is not continuous.
- Scans run 30+ seconds because scan-time work includes live fetching and
  analysis instead of reading precomputed data.
- The WASM ranking is `onnxruntime-web` running quantized MiniLM. There is no
  Rust in the repo today.
- `rmcp` is the official Rust MCP SDK (crates.io: rmcp 3.12.x, Apache-2.0,
  tokio-based). It implements the stable 2026-07-28 spec and remains
  compatible with the pinned 2025-11-25 spec.

## 3. Target architecture

```
agent host (Claude, ChatGPT, VS Code, machine agents)
   |  streamable HTTP, OAuth bearer
   v
Vercel gateway  app/mcp/route.ts      (unchanged: forwarding only)
   v
startfund-mcp   Rust binary, Railway service
   |-- rmcp transport: sessions, SSE, progress, elicitation, resources, prompts
   |-- auth middleware: OIDC discovery, JWKS cache, RS256/ES256 verify
   |-- upstream client: REST calls to the Next.js API
   v
Next.js API on Vercel   (product logic, unchanged plus scan jobs)
   v
Turso + precomputed catalog and evidence store
        ^
        | writes snapshots and crawl state
startfund-crawler   Rust worker, Railway service (second process or service)
   |-- fetching, robots, politeness, host leases, snapshots
   |-- posts extracted candidates to internal TS endpoints for interpretation
```

Layer discipline:

- Protocol concerns live in Rust: transport, sessions, elicitation
  orchestration, progress fan-out, resource serving, prompt definitions.
- Product logic lives in TypeScript: auth policy, metering, extraction,
  evidence interpretation, ranking, billing, outreach drafting.
- Zero product logic in Rust. Zero protocol logic in TypeScript.
- Turso schema is a cross-language contract. Migration files plus a schema
  test are the single source of truth. Both languages only read and write
  through that contract.

One binary, two transports: `startfund-mcp` serves streamable HTTP in the
container and `--stdio` locally, replacing `scripts/mcp.mjs`.

## 4. Migration stages

Each stage has a verification gate. No stage starts until the previous gate
is green.

### M0: contract freeze

Capture today's externally visible behavior as golden tests parameterized by
endpoint URL:

- exact `tools/list` output for public and admin callers
- JSON-RPC error shapes (unauthorized, parse error, unknown tool, batching)
- the RFC 9728 challenge and protected-resource metadata shape
- auth-mode behavior matrix (oauth, admin, shared-secret, open)
- `/health` response shape
- origin validation accept/reject cases

The existing Node tests pin most of this behavior already. Their vectors
port into the harness. Gate: harness passes against the live Node container.

### M1: Rust parity server

`startfund-mcp` in Rust with the same 14 tools, same auth modes, same upstream
dispatch, same error shapes. No new features. Crates: `rmcp` for transport
and protocol types, `reqwest` for upstream and JWKS, `jsonwebtoken` for
RS256/ES256 verification, `tokio` runtime.

Auth port notes: behavioral subtleties must survive. The challenge URL names
the public gateway host, not the container. Key cache TTL and
refetch-once-on-unknown-kid semantics. Timing-safe compare for secrets.
Admin bearer accepted in oauth mode after the JWT check fails.

Deployment: multi-stage Dockerfile, small static binary, deployed as a
second Railway service beside the Node one.

Gate: contract harness passes byte-for-byte against the Rust service, and a
shadow comparison against the Node service shows no diff on the harness
corpus.

Hardening requirement carried from the live red team (VERIFIED 2026-12-06):
the Node `/health` publicly exposes `adminAuth`, `hasKey`, `upstream`, and
`upstreamAuth`, free reconnaissance for anyone who probes the container. The
Rust `/health` must not expose auth posture or internal URLs to
unauthenticated callers. The `/health` golden is adjusted deliberately at that
point and documented as an intentional divergence, never silently.

### M2: cutover

Flip `MCP_UPSTREAM_URL` at the gateway to the Rust service. Reversible in one
env change. Node container stays hot for one week, then decommission.

Gate: live smoke matrix passes (initialize, tools/list, one read tool, one
write tool, OAuth challenge, admin path). Error rate and latency dashboards
clean for the week.

### M3: protocol depth (B2 features)

New features land in Rust only. No parity constraint because none existed
before.

1. `get_opportunity` detail tool, pass-through to the v1 detail endpoint.
2. Resources: `startfund://opportunity/{id}` and `startfund://report/{shareId}`
   via resource templates, served from upstream reads.
3. Prompts: workflow templates (`funding-hunt`, `weekly-watch`,
   `report-for-investor-update`) as static definitions with arguments.
4. Progress notifications on scans: the Rust server polls upstream scan jobs
   and emits `notifications/progress` over the session stream. The caller
   still sees one ordinary synchronous tool call.
5. Elicitation for profile confirmation: `recommend` with an incomplete
   profile triggers `elicitation/requestInput` for the missing flat fields
   instead of a bare error. Hosts without elicitation support receive the
   same error as today. Graceful degradation is a hard requirement.

Gate: integration tests against a mock upstream plus live verification in
at least one host that supports elicitation and one that does not.

### M4: unification and deletion

`--stdio` mode ships in the same binary. `scripts/mcp.mjs`, the Node
`mcp-server/`, and the byte-identical-copy test are deleted. Docs updated.

Gate: stdio binary passes the local MCP smoke flow documented in
docs/mcp.md, run against a production account.

## 5. Ingestion pipeline workstream (Rust crawlers now)

Runs in parallel with M0-M3. Shares the contract-harness pattern.

### P1: continuous operation and scan fast path (TypeScript)

Independent of language, highest value per diff:

- Wire the existing crawlers into continuous scheduling. Move crawler
  execution off Vercel functions; crawler runs belong in a long-running
  environment.
- Make scans read the precomputed catalog and evidence store. Live fetching
  at scan time shrinks to company-specific deep analysis only.
- Pin the latency target in tests. Target: catalog-driven scans complete in
  seconds, not tens of seconds.

### P2: Rust crawl transport

Port to Rust: fetching, robots parsing and enforcement, per-host politeness
and leases, watermark scheduling, snapshot capture. Interpretation stays
TypeScript: extracted candidates and snapshots flow to internal TS endpoints
that own evidence ingestion.

Boundary design: the Rust crawler writes raw snapshots and crawl state to
Turso through the schema contract, and calls internal TS endpoints for
extraction. Which of those two carries which record types gets decided at
implementation planning time, with the schema contract test pinning the
result.

### P3: measurement

Before and after: scan latency distribution, catalog freshness lag (crawl
watermark age per source), coverage. Numbers go in the PR bodies.

## 6. Upstream API additions (TypeScript)

Small, independent, each testable in the existing suite:

- Async scan jobs: POST starts a scan and returns a job id; GET reports
  status and milestones (fetching, ranking, building evidence). Needed for
  honest progress regardless of language choices.
- Detail endpoint pass-through already exists in v1; confirm the shape is
  sufficient for `get_opportunity`.
- Read endpoints sufficient for resource serving (opportunity records,
  shared report snapshots).
- Internal ingestion endpoints for the Rust crawler boundary, auth-scoped
  to the crawler service identity.

## 7. Testing strategy

- Contract harness (M0) is the migration safety net. It survives the
  migration and becomes the permanent black-box MCP test suite.
- Rust: unit tests per crate module, integration tests against a mock
  upstream (wiremock or equivalent), plus the shared contract harness.
- TypeScript: existing 313-test suite keeps running; new endpoints get
  tests in the same style.
- Schema contract test: validates that migrations and the Rust-side schema
  expectations agree. Runs in CI on both sides.
- Prove-it discipline per repo rules: every behavioral fix is demonstrated
  by reverting the source and watching the test fail.

## 8. Explicit non-goals

- No rewrite of product logic in Rust. Auth policy, metering, extraction,
  ranking, billing stay TypeScript.
- B1 (MCP Apps interactive UI) is the next project after this one. Its
  `ui://` linkage will land in the Rust server when built.
- Phase A distribution (registry listings, deploy auto-pipeline, AEO fixes
  from the OpenAEO audit) follows after. Exceptions: the OpenAEO baseline
  audit may run in parallel because it is measurement, not building. And
  funnel opening is pulled forward per user decision 2026-12-06: the invite
  wall was verified live as a 0% conversion dead stop for strangers (browser
  tested with a real inbox: no invite, no magic link, no account). Self-serve
  signup against the existing free-tier metering ships as its own
  TypeScript-first workstream before or parallel with M1, since it needs no
  Rust and the metering already caps abuse.
- Machine payments (x402/MPP) slot last, behind the existing metering.
- No changes to the Vercel gateway beyond the cutover env flip.

## 9. Immediate operational debt

Independent of this program and verified live: the deployed Railway
container is stale (9 tools, missing PR #57 and PR #65). It needs a redeploy
now so remote callers see the current product during the migration build.
This is a one-command operational action, not part of any stage.

## 9a. Deployment consideration: sessions

Today's server is stateless, so any number of replicas works. rmcp streamable
HTTP sessions are stateful per process. Until scale demands otherwise, the
Railway service runs one replica. Session affinity is a non-goal for this
program; it becomes a requirement only when a second replica is needed, and
the spec must be revisited at that point.

## 10. Open questions for the user review

1. Railway layout: one service running two processes (MCP server plus
   crawler worker) or two services? Recommendation: two services, because
   scaling and deploy cadence differ. Cost: one more service bill.
2. Crate pinning: `rmcp` 3.11.x or 3.12.x at build time, decided by age at
   implementation start (7-day minimum age rule).
3. Binary distribution for stdio users at M4: GitHub releases artifacts
   first, package managers later. npm wrapper is a non-goal.
