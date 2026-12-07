# Plan: M0 contract freeze + M1 Rust parity server

Date: 2026-12-06
Spec: docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md
Scope: migration stages M0 and M1 only. M2+ get their own plans when reached,
because their details are informed by what this slice learns.

## Verified inputs (closed before writing)

- rmcp supports server-side elicitation: `context.peer.elicit::<T>()`,
  `elicit_safe!` macro, error return when the client lacks support. This is
  the graceful-degradation shape the spec requires.
  (github.com/modelcontextprotocol/rust-sdk examples/servers/elicitation_stdio.rs)
- rmcp supports progress notifications: `progressToken` from request meta,
  `ProgressNotificationParam` emission. (examples/servers/progress_demo.rs)
- Live container redeployed and verified 2026-12-06: `/health` lists all 14
  tools. M0 golden captures reflect the real current product.
- Crate pinning rule: newest rmcp 3.x release at least 7 days old at build
  start. Check `crates.io/crates/rmcp` versions at task M1-1.

## Execution rules

- Work happens on branches off `origin/main`, one PR per task group.
- The existing Node suite (313 tests) must pass on every PR: `npm test`.
- Rust verification per task: `cargo test` plus `cargo clippy -- -D warnings`.
- Prove-it discipline: golden-harness behavior pinned by mutation at least
  once per milestone.
- Do not delete or alter the Node `mcp-server/` in this slice. It is the
  reference implementation and the rollback target.

---

## M0: contract freeze harness

Goal: a black-box test harness that runs against any MCP endpoint URL and
pins today's externally visible behavior. Harness lives in the TypeScript
test infrastructure because that is where HTTP test tooling already exists.

### Task M0-1: harness skeleton

Files:
- create `tests/mcp-contract/harness.mjs`
- create `tests/mcp-contract/README.md` (how to run, what env it needs)

Behavior:
- Reads `MCP_CONTRACT_URL` (required) and optional `MCP_CONTRACT_TOKEN`,
  `MCP_CONTRACT_ADMIN_TOKEN`, `MCP_CONTRACT_SECRET` from env.
- Exposes `post(message, {token})` doing raw JSON-RPC POSTs and returning
  `{status, headers, body}` uninterpreted.
- Exposes `get(path)` for `/health` and the metadata path.
- Zero dependencies beyond node stdlib fetch.

Verify: `node -e "import('./tests/mcp-contract/harness.mjs')"` loads clean.

### Task M0-2: golden capture suite

Files:
- create `tests/mcp-contract/contract.test.ts`
- create `tests/mcp-contract/golden/` (captured outputs, gitignored at first,
  committed once reviewed)

Cases, each pinned exactly:
1. `initialize` response shape (serverInfo, protocolVersion, capabilities)
2. `tools/list` for unauthenticated-but-authorized public caller: exact tool
   count and exact set of names, plus full schema JSON snapshot
3. `tools/list` with admin credential: 14 names including the three
   `admin_*` tools
4. unauthorized call: HTTP 401, exact error code `-32001`, presence and
   shape of `www-authenticate` challenge header
5. malformed JSON: `-32700`; unknown method: JSON-RPC error shape;
   batch input array behavior
6. `GET /health`: exact key set
7. `GET /.well-known/oauth-protected-resource`: metadata shape
8. origin validation: accepted and rejected Origin headers
9. wrong content-type: 415; GET on `/mcp`: 405

The suite runs in capture mode (`MCP_CONTRACT_CAPTURE=1` writes goldens)
and compare mode (default, asserts equality modulo a documented volatile
field list: timestamps, version strings).

Verify: capture against local Node server, then compare passes against the
same server. Mutation gate: corrupt one golden, confirm compare fails,
restore.

### Task M0-3: live baseline

Run compare mode against the live Railway container and the Vercel gateway
URL. Record both results in the PR body. Differences between direct-container
and gateway behavior (there will be some, per the forwarded-host comments in
app/mcp/route.ts) are documented, not fixed.

Gate: harness green against both, divergences written down.
PR: "M0: MCP contract freeze harness".

---

## M1: Rust parity server

Goal: `startfund-mcp` binary passing the M0 harness byte-for-byte, deployed
as a second Railway service.

### Task M1-1: cargo workspace scaffold

Files:
- create `Cargo.toml` (workspace), `crates/startfund-mcp/Cargo.toml`,
  `crates/startfund-mcp/src/main.rs`
- update `.gitignore` (`/target`)
- create `.github/workflows/rust.yml` or extend ci.yml: fmt check, clippy,
  cargo test, cargo build --release

Decisions:
- Workspace layout from day one, so the crawler crate joins as a member in
  P2 without restructuring.
- Dependencies: `rmcp` (features: server, streamable-http transport as
  documented in the version pinned), `tokio` (rt-multi-thread, macros),
  `reqwest` (rustls, json), `jsonwebtoken`, `serde`, `serde_json`,
  `tracing`, `tracing-subscriber`. No openssl. MSRV per rmcp (1.88).
- Edition 2024, matching the rmcp workspace.

Verify: `cargo build` and a hello-world rmcp server responding to
`initialize` locally. CI green.

### Task M1-2: auth gate port

Files:
- `crates/startfund-mcp/src/auth.rs`
- `crates/startfund-mcp/src/auth_tests.rs` (or inline `#[cfg(test)]`)

Port of `mcp-server/auth.mjs` semantics, behavior-for-behavior:
- mode resolution: oauth / admin / shared-secret / open, same precedence
- OIDC discovery fetch, cached; JWKS fetch with 10-minute TTL per kid,
  one refetch on unknown kid
- RS256/ES256 verification via `jsonwebtoken`; audience and issuer checks
  matching Node behavior; 60-second clock skew
- timing-safe comparison for shared secret and admin token, with the same
  hash-both-sides construction
- RFC 9728 challenge construction naming the public origin
  (`MCP_RESOURCE_URL` or forwarded host), never the container host
- admin bearer accepted in oauth mode after JWT verification fails
- caller classification: oauth / admin / other, driving tool visibility

Test vectors: port the cases from `tests/mcp-auth.test.mjs` (Node) one for
one, including the refusal cases. JWKS and discovery are mocked with a
local hyper/axum test server or `wiremock`.

Verify: `cargo test` green. Mutation gate: flip one precedence rule,
confirm a ported test fails, restore.

### Task M1-3: upstream client

Files:
- `crates/startfund-mcp/src/upstream.rs`

Behavior:
- Maps each tool call to the same upstream REST request the Node
  `mcp-protocol.mjs` performs, same paths, same bodies, same headers.
- Bearer propagation: oauth/admin callers act as themselves (user token
  upstream); shared-secret/open modes use `STARTFUND_API_KEY` service key.
- Sends `x-startfund-client: mcp` so metering marks MCP usage.
- Timeouts and error mapping match Node behavior: upstream non-2xx becomes
  the same JSON-RPC error shapes the harness pinned.

Verify: integration test against a wiremock upstream asserting exact
outgoing request shape for at least one read tool, one write tool, and one
admin tool.

### Task M1-4: tool surface parity

Files:
- `crates/startfund-mcp/src/tools.rs`
- `crates/startfund-mcp/assets/tool-specs.json` (generated)

Key trick for byte-parity: extract the exact tool spec objects from
`scripts/mcp-protocol.mjs` into a JSON snapshot with a small node script
(`scripts/extract-tool-specs.mjs`), commit the snapshot, and have the Rust
server serve those schema objects verbatim. Dispatch logic maps tool name
to upstream call per M1-3.

Admin visibility: `visibleSpecs` behavior ported — admin callers see all 14,
others see 11.

Verify: M0 harness compare mode passes `tools/list` cases against the Rust
server for both caller classes.

### Task M1-5: HTTP surface parity

Files:
- `crates/startfund-mcp/src/server.rs`, `src/origin.rs`

Behavior:
- `/health` same key set as Node (values may differ where they describe the
  implementation, documented in the volatile list)
- `/.well-known/oauth-protected-resource` metadata endpoint
- origin validation: same accept/reject logic as `validMcpOrigin`
- 404/405/415 behaviors, 1 MiB body limit, batch array handling
- JSON-RPC over POST. Note: rmcp streamable-HTTP transport is a superset of
  today's responder; where transport behavior diverges from the pinned
  golden (SSE headers on GET, session ids), the harness volatile list is
  extended with written justification in the PR body, never silently.

Verify: full M0 harness green against locally running Rust server.

### Task M1-6: Dockerfile and Railway service

Files:
- `crates/startfund-mcp/Dockerfile` (or root-level, decided by Railway
  build context), `.dockerignore`
- Railway: new service `mcp-rust` in project `startfund-mcp`, manually
  created, same env vars as the Node service except service-specific ones

Dockerfile: `rust:1` bookworm builder, `cargo build --release`, runtime
`debian:bookworm-slim` or distroless static, binary only. Target under 30 MB.

Verify: image builds locally, container passes M0 harness. Deploy to the
new Railway service, run M0 compare against its public URL.

### Task M1-7: shadow comparison

Files:
- `tests/mcp-contract/shadow.mjs` — runs the golden corpus against both the
  Node service and the Rust service and diffs responses field by field

Run for one week passively? No: actively, on demand, since traffic cannot
be mirrored at the gateway in this slice. The shadow script is run in CI on
demand and before cutover.

Gate: shadow diff empty modulo the documented volatile list.

PR: "M1: Rust MCP parity server". Merge after review; production traffic
does not move in this slice.

---

## Explicitly not in this slice

- No elicitation, progress, resources, or prompts (M3, though rmcp support
  is now verified available).
- No scan jobs upstream endpoint (M3 prerequisite, planned with M3).
- No crawler work (P-track, own plan).
- No stdio mode (M4).
- No cutover (M2).
- No deletion of Node code.

## Risks carried into implementation

1. rmcp streamable-HTTP transport behavior diverges from the minimal
   responder in ways the golden harness did not capture (SSE framing,
   session negotiation). Mitigation: M1-5 documents divergences explicitly;
   M2 cutover plan includes a host-integration smoke matrix with real
   clients.
2. `jsonwebtoken` crate JWKS handling is lower-level than Node's manual
   cache; the TTL/refetch semantics are re-implemented, not library-provided.
   Mitigation: ported test vectors include the cache-timing cases.
3. Tool schema drift if `scripts/mcp-protocol.mjs` changes mid-build.
   Mitigation: extract script runs in CI and fails the build when the
   committed snapshot is stale.

---

## Completion record

Date: 2026-12-07
Status: M0 and M1 implementation complete. Production traffic has not moved.

### Verified results

- PRs #79 through #89 are merged. PR #89 was documentation-only.
- Final merged-head gates at `27bf8ce`: clippy passed, release build passed,
  25 Rust tests passed, 321 TypeScript tests passed, and `npx tsc --noEmit`
  exited 0.
- The public M0 harness against the live Rust service passed 6 tests and
  failed 0.
- The live shadow comparison passed 6 cases with one documented difference:
  `$.body.dpop_signing_alg_values_supported`.
- The shadow negative control failed all 6 cases with `MUTATION_STATUS=1`
  when pointed at a mismatched mock.
- The Rust image size was 15.2 MB, below the 30 MB target.
- The hardened Railway deployment reached `SUCCESS`. Live `/health` exposes
  exactly `ok` and `tools`, with 14 tools.

### Implementation differences from the task text

- The container uses a static musl binary in a `scratch` runtime, not the
  original Debian runtime shape. The Debian image measured 169 MB.
- `/health` does not use the original broad key set. PR #86 intentionally
  removed auth posture, upstream, admin, and key posture fields.
- Live authenticated shadow comparison did not run because
  `MCP_CONTRACT_TOKEN` and `MCP_CONTRACT_ADMIN_TOKEN` were unavailable. Rust
  unit tests cover auth, tool visibility, and upstream request shapes locally.

### Carried forward to M2

- Write the M2 cutover plan before moving traffic.
- Include authenticated shadow cases and real-client streamable-HTTP smoke
  coverage before cutover.
- Keep the Node implementation as the rollback target.
