# Red-team fix coordination

Date: 2026-12-15
Owner: coordinator (main session)
Status: Code merged; production verified

## Scope

This file coordinates the input-validation branch `fix/mcp-input-hardening`.
Exposure hardening is implemented in the stacked branch series. Production environment changes remain approval-gated.

## Fixed contracts

1. `tools/call` arguments must be a JSON object when present.
2. `arguments:null`, arrays, strings, and numbers are rejected. No tool dispatch occurs.
3. Schema violations return JSON-RPC `-32602` with the generic message `Invalid params`.
4. Unknown tools keep the existing `-32602` message `Unknown tool`.
5. Every object schema in the advertised MCP tool contract uses `additionalProperties:false`.
6. Node rejects invalid UTF-8 and JSON nesting deeper than 128 levels with `-32700`.
7. Error text stays generic. It must not echo attacker input, schema paths, secrets, or upstream internals.

## Evidence basis

- VERIFIED by report: `research/redteam-inputs.md` records undeclared fields, wrong types, coercion, non-object arguments, and oversized inputs reaching upstream validation.
- VERIFIED by report: `research/redteam-protocol.md` records Node accepting 300-deep JSON and invalid UTF-8 while Rust rejects them.
- VERIFIED in this session: subagent review found that the MCP container copies only three `.mjs` files and has no `node_modules`, so the Node validator cannot use zod or Ajv.
- VERIFIED in this session: subagent review found that rmcp routes malformed `tools/call` shapes into its custom-request fallback before `call_tool` runs.

## Ownership

| Task | Owner | File scope | Status |
|---|---|---|---|
| NODE-VALIDATION | implementer-node | `scripts/mcp-protocol.mjs`, `mcp-server/mcp-protocol.mjs`, `mcp-server/server.mjs`, `tests/mcp-protocol.test.ts`, `tests/mcp-admin-tools.test.ts` | Complete |
| RUST-VALIDATION | implementer-rust | `crates/startfund-mcp/Cargo.toml`, `Cargo.lock`, `crates/startfund-mcp/src/main.rs`, `crates/startfund-mcp/src/server.rs`, `crates/startfund-mcp/src/upstream.rs`, `crates/startfund-mcp/src/tools.rs` | Complete |
| INTEGRATION | coordinator | all files after both tasks | Complete |

## Rules

1. Owners do not edit files outside their scope.
2. Owners do not run project-wide suites while parallel edits are active.
3. Owners may run targeted tests that only use their own files.
4. The coordinator runs the final positive and negative verification.
5. SUPERSEDED in part: the user explicitly approved pushing small feature PRs. Pushes happened under that approval. No deploy, Railway mutation, Vercel mutation, database mutation, or production mutation has approval yet.

## Decisions

1. `arguments:null` fails closed. The red-team recommendation outranks the old Node behavior.
2. Strict object schemas are part of the public MCP contract. Unknown fields are rejected even when upstream zod would strip them.
3. The Rust implementation may add a maintained JSON Schema dependency if needed. The Node implementation must stay dependency-free because its container has no package directory.
4. The live `share_report.requestId` drift is deployment staleness, not a repository schema drift. The lockstep artifact already contains the field.
5. Decision 3 is superseded for this branch. Both runtimes use small local validators for the exact schema subset in use. Rust may use the already locked `regex = 1.13.2` crate as a direct dependency, but must not fetch a new JSON Schema crate. This reduces dependency and audit surface.
6. VERIFIED in this session: the coordinator tightened every object schema with `additionalProperties:false` before delegation. Command output: `tool specs current: 11 public and 3 admin`.

## Review notes (read-only reviewer, 2026-12-15)

- REPORTED: `tests/mcp-write-surface.test.ts` uses `companyCountry:" uk "` in a valid-looking retry path. Strict schema validation intentionally rejects that value, so the test must use a schema-valid country while preserving the retry assertion.
- REPORTED: Rust `regex` treats `\d` as Unicode digits by default. MCP schemas use JSON Schema/JavaScript regex behavior, where `\d` is ASCII. The Rust validator must disable Unicode digit behavior.
- VERIFIED: JavaScript does not accept a trailing newline before `$` in these patterns. Command output: `"uk\n" false false`. The reviewer's trailing-newline warning is not a real divergence for the current patterns.
- SUPERSEDED: `format:"uuid"` was first implemented as the lenient hyphenated hexadecimal shape. That decision was wrong for this surface because upstream share creation uses `z.uuidv4()`. See the contract parity corrections below.
- REPORTED: very deep input can overflow `JSON.parse` before a post-parse depth check. The Node transport should scan raw bytes before parsing.

## Verification (2026-12-15)

- VERIFIED: `npm test` finished with `tests 349`, `pass 349`, `fail 0`.
- VERIFIED: `cargo test -p startfund-mcp --offline` finished with `test result: ok. 34 passed; 0 failed`.
- VERIFIED: `cargo clippy -p startfund-mcp --offline -- -D warnings` finished successfully.
- VERIFIED: `npx tsc --noEmit` exited 0 with no output.
- VERIFIED: `node scripts/extract-tool-specs.mjs --check` printed `tool specs current: 11 public and 3 admin`.
- VERIFIED: serde_json 1.0.151 accepts array nesting depth 127 and rejects depth 128. Temporary offline probe output: `127 true`, `128 false`.
- VERIFIED negative probe: with only the Node schema-validation call disabled, `tests/mcp-protocol.test.ts` exited 1 with `pass 9`, `fail 2`.
- VERIFIED negative probe: with only the Node UTF-8/depth guard disabled, `tests/mcp-transport-hardening.test.ts` exited 1 with `pass 1`, `fail 2`.
- VERIFIED negative probe: with only the two Rust schema-validation calls disabled, the Rust schema integration test exited 101 with `0 passed; 1 failed`.
- SUPERSEDED: an earlier zod probe checked generic UUID behavior, not the actual `z.uuidv4()` upstream schema. Its conclusion that the boundary should stay lenient was wrong. See the contract parity corrections below.
- VERIFIED correction to the reviewer note: JavaScript `$` does not match before a trailing newline without the multiline flag. Probe output for `uk\n` was false.

## Exposure hardening verification (2026-12-15)

- IMPLEMENTED: optional `MCP_GATEWAY_SECRET` / `x-startfund-gateway` trust-secret gate on the Node and Rust `/mcp` handlers. The public app gateway sends the header only when the variable is configured. `/health` and protected-resource metadata stay public.
- IMPLEMENTED: matching response hardening headers on both upstreams: CSP, frame denial, nosniff, no-referrer, HSTS `max-age=63072000`, and restrictive permissions policy.
- IMPLEMENTED: Node protected-resource metadata now includes `dpop_signing_alg_values_supported`; the shadow allowlist entry is removed.
- DOCUMENTED: DCR has a provider-default `/oauth2/register` rule of 5 requests per 60 seconds unless disabled, but production effectiveness depends on client-IP resolution and rate-limit storage.
- DOCUMENTED: trust-secret rollout order. Set Vercel first, then both upstreams, then redeploy.
- VERIFIED: targeted Node tests finished `tests 21`, `pass 21`, `fail 0`.
- VERIFIED: `cargo test -p startfund-mcp --offline` finished `35 passed; 0 failed`.
- VERIFIED: full `npm test` finished `tests 352`, `pass 352`, `fail 0` after the exposure implementation.
- VERIFIED: `cargo clippy -p startfund-mcp --offline -- -D warnings` finished successfully after the exposure implementation.
- VERIFIED negative probe: disabling only the Node gateway-trust check made the gateway-secret test exit 1 with actual status 200 where 401 was expected.
- VERIFIED negative probe: disabling only the Rust gateway-trust check made the Rust gateway-secret test exit 101 with actual status 200 where 401 was expected.

## Contract parity corrections (2026-12-15)

- IMPLEMENTED: `get_funding_updates.type` now includes upstream-supported `funder.new` and `funder.status_changed` on both runtimes.
- IMPLEMENTED: Rust now validates malformed `_meta`, `inputResponses`, and `requestState` shapes before tool lookup, matching Node.
- IMPLEMENTED: `format:"uuid"` now means UUID version 4 with the standard variant on both runtimes. This corrects the earlier lenient-shape decision. The upstream schema is `z.uuidv4()` (`app/api/assistant/route.ts:15`). VERIFIED zod probe: valid v4 true, uppercase v4 true, nil UUID false, version 1 false, nonstandard variant false.
- VERIFIED: Node protocol tests finished `tests 13`, `pass 13`, `fail 0` after the corrections.
- VERIFIED: Rust tests finished `35 passed; 0 failed` after restoration.
- VERIFIED negative probe: reverting the Node funder enum additions and strict UUID pattern made `tests/mcp-protocol.test.ts` exit 1 with `pass 11`, `fail 2`.
- VERIFIED negative probe: reverting the Rust funder enum additions, strict UUID pattern, and metadata-shape check made cargo exit 101 with `32 passed; 3 failed`. The failing tests were the UUID unit test, the invalid-input integration test, and the valid-input integration test.
- VERIFIED probe of the remaining envelope parity finding: Rust/rmcp rejects `tools/list` with string params and non-string/non-numeric IDs as HTTP 400 `-32600`; Node accepts those envelopes and returns results. This residual divergence is not fixed in the input-validation PRs.
- VERIFIED correction to the reviewer note on non-finite floats: a raw `1e400` input produced HTTP 200 `-32602 Invalid params` on both runtimes in the local probe. The predicted Rust `-32700` split did not occur.
- DOCUMENTED residual behavior change: strict advertised profile schemas intentionally reject upstream-only fields such as `email`, `inferredRegion`, `priorNihAward`, and `plansClinicalTrial`. This is a privacy-preserving contract narrowing, not a parity accident.
- VERIFIED: after updating the existing MCP bridge expectation to the corrected upstream type list, full `npm test` finished `tests 354`, `pass 354`, `fail 0`; `npx tsc --noEmit`, the spec extraction check, and the protocol-copy byte comparison also passed in the same command.

## Stdio transport hardening (2026-12-15)

- IMPLEMENTED: `scripts/mcp.mjs` now splits raw stdin bytes into lines itself, validates UTF-8, and applies the same depth-128 pre-parse boundary as the HTTP transport through shared `parseJsonBytes`.
- IMPLEMENTED: `mcp-server/server.mjs` now uses the same shared parser instead of a duplicate scanner.
- VERIFIED: `tests/mcp-protocol.test.ts` finished `tests 14`, `pass 14`, `fail 0`, including invalid UTF-8, depth 128, chunk-split input, and a final line without a newline over stdio.
- VERIFIED negative probe: disabling only the stdio parse-error branch made the stdio hardening test exit 1. The actual error code was `-32600 Invalid request`; expected `-32700 Invalid JSON`.
- VERIFIED: full `npm test` finished `tests 355`, `pass 355`, `fail 0` after stdio hardening.
- VERIFIED: `cargo test -p startfund-mcp --offline` finished `35 passed; 0 failed`; clippy also passed.

## Final review corrections (2026-12-15)

- CORRECTION: the final reviewer's forwarded-header finding was wrong for the origin gate. VERIFIED locally with `validMcpOrigin`: Node printed `node joined forwarded origin accepted: false` for `x-forwarded-host: localhost:444, edge.example`. Node and Rust both reject a comma-joined forwarded host in the origin gate. The reviewer confused the auth module's CSV handling with the origin gate. No code change was made for that finding.
- IMPLEMENTED: Rust batch dispatch now removes `content-length` and `transfer-encoding` when it rebuilds one rmcp request per batch item. This prevents stale framing metadata on rewritten bodies.
- IMPLEMENTED: Rust now treats duplicate `x-startfund-gateway` values as one comma-joined value, matching Node's strict rejection behavior. A single correct value still passes.
- VERIFIED negative proof: removing the framing-header strip made `rebuilt_requests_drop_body_framing_headers` exit 101. The failure was `assertion failed: !rebuilt.headers().contains_key("content-length")`.
- VERIFIED negative proof: reverting duplicate gateway joining made `duplicate_gateway_values_do_not_reduce_to_the_first_value` exit 101. The actual value was `Some("secret")`; expected `Some("secret,secret")`.
- VERIFIED: after restoration, `cargo test -p startfund-mcp --offline` finished `37 passed; 0 failed`; clippy and rustfmt checks passed.

## Production remediation (2026-12-15)

- VERIFIED before remediation: both direct Railway upstreams returned HTTP 200 with a tool list for an admin bearer and no gateway secret. Output summary: `mcp-production-e2dfd411.up.railway.app 200 tool-list`; `mcp-rust-production.up.railway.app 200 tool-list`.
- VERIFIED before remediation: production discovery included `registration_endpoint: https://startfund.ironvale.llc/api/auth/oauth2/register`. A non-creating registration probe returned HTTP 400 `client_credentials grant requires authenticated registration`, proving unauthenticated registration passed the auth gate.
- IMPLEMENTED with explicit user approval: production `MCP_GATEWAY_SECRET` is set in Vercel and both Railway services. The value is 64 hexadecimal characters. It is not recorded here. Railway verification: both services present, length 64, values identical.
- IMPLEMENTED with explicit user approval: production `MCP_ALLOW_DCR` and `MCP_ALLOW_UNAUTHENTICATED_DCR` were overwritten to `0`. The exact string is not `1`, so both gates are off.
- DEPLOYED with explicit user approval: Vercel production deployment `dpl_E4nzVbbQKyQc44fVpwQKb9hqHxJ7` is READY on commit `9d2d727c5af48b2d1c8531df4677cda1b059762a`, branch `fix/mcp-rust-request-parity`. This is an unmerged PR branch because GitHub Actions is blocked by account billing.
- DEPLOYED with explicit user approval: Railway Node deployment `03aab83e-b0d7-4584-a04c-14df6a0ef35e` finished SUCCESS. Railway Rust deployment `f9fb5d22-f148-4b9f-80e5-44fb350903c7` finished SUCCESS.
- VERIFIED after remediation: production discovery now reports `registration_endpoint <absent>`. The same non-creating registration probe returns HTTP 403 `Client registration is disabled`.
- VERIFIED after remediation: public gateway `POST https://startfund.ironvale.llc/mcp` with an admin bearer returned HTTP 200 and a tool list. `x-startfund-via: gateway` was present. The token did not appear in the response body.
- VERIFIED after remediation: direct Node upstream with the same admin bearer and no gateway header returned HTTP 401 `Unauthorized`. The public gateway still returned HTTP 200.
- VERIFIED after remediation: direct Rust upstream with the same admin bearer and no gateway header returned HTTP 401 `Unauthorized`. The same request with the correct gateway header returned HTTP 200 and a tool list.
- VERIFIED after remediation: a mass-assignment probe against the public gateway returned `-32602 Invalid params`. The same probe against direct Rust with the correct gateway header returned `-32602 Invalid params`.
- VERIFIED after remediation: authenticated invalid UTF-8 through the public gateway returned HTTP 400 `-32700 Invalid JSON`.
- VERIFIED after remediation: direct Node 401 responses include `x-content-type-options: nosniff`, `x-frame-options: DENY`, `referrer-policy: no-referrer`, `strict-transport-security: max-age=63072000`, restrictive CSP, and restrictive permissions policy. Direct Rust checks also returned `x-content-type-options: nosniff`.
- CLEANED with explicit user approval: deleted exactly five pending `opportunity_suggestions` rows marked `REDTEAM-PROBE` at `https://example.com/redteam`, one unowned `oauthClient` row named `REDTEAM-PROBE`, and its one `oauthClientResource` link. Command output: `rows_affected [ 1, 1, 5 ]`, then `leftovers { clients: 0, links: 0, suggestions: 0 }`.
- NOT CLEANED: other test-looking OAuth clients remain: `dcr-probe`, `devin-e2e-test`, `startfund-mcp-shadow`, and `DSH local probe`. They were outside the exact deletion approval.
- SUPERSEDED: the unmerged-branch operational risk ended when PRs #101 through #106 merged into `main` on 2026-12-15. The user explicitly overrode the GitHub Actions gate and requested local CI replacement checks.

## Merge and final production verification (2026-12-15)

- VERIFIED local CI replacement: subagent `2205c9ca` reported `npm test` exit 0 with `tests 355`, `pass 355`, `fail 0`; `npx tsc --noEmit` exit 0; spec extraction exit 0; protocol-copy comparison exit 0; rustfmt exit 0; clippy exit 0; and `cargo test -p startfund-mcp --offline` exit 0 with `37 passed; 0 failed`.
- VERIFIED local CI replacement: subagent `2a1241dd` reported pass for `npm run build`, workspace clippy, workspace tests, release build, rustfmt, spec extraction, and protocol-copy comparison. It reported one `npm test` failure: `354/355` passed and `MCP bridge documents and routes get_funding_updates` timed out after five seconds. The second subagent and the coordinator's direct rerun both produced `355/355` passes. The single timeout was not root-caused.
- VERIFIED direct coordinator rerun: `npm test` exit 0 with `tests 355`, `pass 355`, `fail 0`, duration `9475.203292 ms`.
- MERGED with explicit user approval: PR #101 merge commit `0f201643abd729e46b2ef6d0654351fda55d6cdb`.
- MERGED with explicit user approval: PR #102 merge commit `72c97b168209448d1fdc848bd8aa52f64baa8372`.
- MERGED with explicit user approval: PR #103 merge commit `383123ca374401626bda429d2ce400eb9220f77b`.
- MERGED with explicit user approval: PR #104 merge commit `bee463cae2d5d1258a6fb89362f9d5e549c4fe41`.
- MERGED with explicit user approval: PR #105 merge commit `881fb6ccd80004b96edc9c1081c98023ed58b7c1`.
- MERGED with explicit user approval: PR #106 merge commit `09884f0b1147100a625c9294585ef5d97ac38a2e`.
- VERIFIED: `origin/main` is `09884f0b1147100a625c9294585ef5d97ac38a2e`. Its tracked tree exactly matches verified branch commit `9d2d727c5af48b2d1c8531df4677cda1b059762a`.
- DEPLOYED: Vercel production deployment `dpl_2PxU8oyPzRt52gsdd6Y22fSZ2kdM` is READY on `main` merge commit `09884f0b1147100a625c9294585ef5d97ac38a2e`. Its aliases include `startfund.ironvale.llc`.
- VERIFIED live after the final deployment: authenticated public gateway `tools/list` returned HTTP 200 with tools. Direct Node and Rust upstreams with the same bearer and no gateway header returned HTTP 401 with error code `-32001`. Direct Node and Rust upstreams with the correct gateway header returned HTTP 200 with tools. No response reflected the gateway secret.
- VERIFIED live after the final deployment: public gateway mass-assignment probe returned HTTP 200 with JSON-RPC error `-32602` and no result. Authenticated invalid UTF-8 returned HTTP 400 with JSON-RPC error `-32700` and no result.
- VERIFIED live after the final deployment: RFC 8414 metadata at `/.well-known/oauth-authorization-server/api/auth` returned HTTP 200. `registration_endpoint` was absent. `client_id_metadata_document_supported` was true. The non-creating registration probe returned HTTP 403, `Client registration is disabled` was present, and no `client_id` was created.
- VERIFIED live after the final deployment: the homepage returned HTTP 200 with 39,064 bytes.
