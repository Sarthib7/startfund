# Plan: M2 Rust MCP cutover

Date: 2026-12-07
Spec: docs/superpowers/specs/2026-12-06-mcp-first-rust-architecture-design.md
Scope: M2 only. Prove authenticated parity, prove real-client streamable HTTP behavior, move the public gateway to the Rust service, watch production for one week, and keep the Node service hot as the rollback target.

## Evidence base

- VERIFIED 2026-12-07: Railway project `startfund-mcp`, environment `production`, has services `mcp`, `mcp-rust`, and `crawler` in `SUCCESS` state.
- VERIFIED 2026-12-07: `mcp` and `mcp-rust` have the same public configuration values: `MCP_RESOURCE_URL=https://startfund.ironvale.llc/mcp`, `OAUTH_AUDIENCE=https://startfund.ironvale.llc/mcp`, `OAUTH_ISSUER=https://startfund.ironvale.llc/api/auth`, and `STARTFUND_URL=https://startfund.ironvale.llc`.
- VERIFIED 2026-12-07: neither Railway MCP service lists `MCP_ADMIN_TOKEN` among its variable keys. Live Node `/health` reports `adminAuth:false`.
- VERIFIED 2026-12-07: live Node `/health` keys are `adminAuth`, `auth`, `hasKey`, `ok`, `tools`, `upstream`, and `upstreamAuth`. Live Rust `/health` keys are only `ok` and `tools`. Both report 14 tools.
- VERIFIED 2026-12-07: Vercel production does not list `MCP_UPSTREAM_URL`. The app gateway uses the code default `https://mcp-production-e2dfd411.up.railway.app/mcp` from `app/mcp/route.ts`.
- VERIFIED 2026-12-07: `app/mcp/route.ts:54-91` forwards selected headers, rewrites `x-forwarded-host` and `x-forwarded-proto`, streams the upstream body, and adds `x-startfund-via: gateway`. Direct-service tests therefore do not prove the full public path.
- VERIFIED 2026-12-07: `tests/mcp-contract/shadow.mjs:77-85` sends `content-type` but no `Accept` header. REPORTED by the reviewer subagent: the local Rust service answered `406` without `Accept: application/json, text/event-stream` and `200` with it. Authenticated shadow cases must send that header.
- VERIFIED 2026-12-07: the Rust service uses stateless JSON responses: `with_legacy_session_mode(false)` and `with_json_response(true)` at `crates/startfund-mcp/src/main.rs:94-98`. The existing service does not provide legacy sessions or server-initiated SSE streams.
- VERIFIED 2026-12-07: `MCP_DCR_SCOPES` is `["mcp:tools"]` at `lib/mcp-oauth-options.ts:17`. `docs/connect-chatgpt.md:106` records that a DCR client cannot request `offline_access` in the current configuration.
- VERIFIED 2026-12-07: `docs/connect-chatgpt.md:103` says CIMD is the default client identity mechanism for current MCP clients. `docs/connect-chatgpt.md:110` says widening DCR scopes is a separate product decision.
- REPORTED by the reviewer subagent: no smoke, probe, synthetic, or monitor script exists in the repository. The rollback plan must create one before cutover.
- REPORTED by Vercel documentation: environment variable changes apply only to new deployments. Source: https://vercel.com/docs/environment-variables/managing-environment-variables
- INFERRED: the admin path cannot be shadow-tested live until the same admin bearer is configured on both Railway services.
- INFERRED: direct-service host tests exercise the Rust transport, but they are not identical to the public gateway path. Preview or public-gateway smoke is still required.

## Execution rules

- Do not move production traffic before every pre-cutover gate is green.
- Ask before every Railway or Vercel mutation.
- Ask again before the production cutover and before any rollback or decommission.
- Small PRs. Local verification is the merge gate while GitHub Actions billing is broken.
- Never print access tokens, admin tokens, client secrets, waitlist entries, account data, or user data in logs, test output, pull requests, or handoff documents.
- Keep the Node service deployed and unchanged for one week after cutover.

## Decisions approved before implementation

The current production contract is stateless POST-only streamable HTTP with JSON responses. The Rust service matches that contract. It does not provide legacy sessions or GET SSE streams. This is narrower than the long-term architecture language that names sessions and SSE.

Approved M2 decision, 2026-12-07: treat stateless POST-only behavior as the production contract for this cutover. Test whether Claude, Cursor, and MCP Inspector complete the required operations in that mode. Defer sessions and server-initiated SSE to a later migration. Keep one Rust replica until that later decision.

The M1 shadow run also exposed one direct-service metadata difference: Rust emits `dpop_signing_alg_values_supported`, while the direct Node upstream omits it. Approved M2 decision, 2026-12-07: declare direct-service metadata informational because public metadata is served by the app auth handler. Keep public metadata as a gated check.

## Cutover blockers to close first

1. Authenticated shadow coverage is missing.
2. The shadow harness omits the `Accept` header that authenticated Rust requests need.
3. Admin credentials are not configured on either MCP service.
4. OAuth client identity and refresh behavior are not ready. DCR clients currently cannot request `offline_access`.
5. Successful write parity has no repeatable fixture, quota budget, or cleanup procedure.
6. No probe script exists. HTTP status alone is insufficient because tool failure can be HTTP 200 with `result.isError: true`.
7. The full Vercel-to-Rust public path is unproven.

---

## Task M2-1: OAuth client identity and refresh readiness

Goal: make the OAuth path work for real MCP hosts before testing the Rust cutover.

Implementation work:

1. Trace the exact client identity mechanism used by Claude Desktop, Cursor, and MCP Inspector. Record CIMD or DCR per host. Do not assume DCR.
2. Write focused tests that reproduce the current scope rule: a DCR client registered with only `mcp:tools` cannot obtain a refresh token.
3. Make the smallest scope change needed for refresh-token support. The likely change is adding `offline_access` to DCR registration capability in `lib/mcp-oauth-options.ts`. Choose default scope versus allowed scope only after reading the provider behavior and host registration body. Do not widen unrelated scopes.
4. Confirm that CIMD clients can request `offline_access` when their metadata declares it. If they cannot, fix that path in the same small PR or record a separate blocker.
5. Write `scripts/mcp-shadow-token.mjs`. It registers or reuses one dedicated local test client, starts a loopback callback listener, completes authorization code plus PKCE, writes tokens to a gitignored mode-0600 file, and prints only expiry and scope metadata.
6. Reuse the stored client registration on later runs. Do not register a new production client for every run. Registration rows have no operator cleanup path.
7. Prove one refresh-token round trip. Print only `refresh=ok` or `refresh=failed`, never token material.

Gate: a dedicated test account has an access token with audience `https://startfund.ironvale.llc/mcp`, scope `mcp:tools`, and a working refresh token.

## Task M2-2: authenticated shadow harness

Goal: extend `tests/mcp-contract/shadow.mjs` into a credential-aware matrix.

Implementation requirements:

- Send `Accept: application/json, text/event-stream` on every JSON-RPC POST.
- Accept `MCP_CONTRACT_TOKEN` for a dedicated non-write Free account.
- Accept `MCP_CONTRACT_WRITE_TOKEN` for a dedicated pre-cutover write test account.
- Accept `MCP_CUTOVER_WRITE_TOKEN` for a separate post-cutover write test account.
- Accept `MCP_CONTRACT_ADMIN_TOKEN` for the operator bearer.
- Require `MCP_SHADOW_WRITE=1` for the successful write case. The pre-cutover gate is not green unless this flag was used.
- Generate one `MCP_SHADOW_RUN_ID` per run. Use it in the test suggestion name and URL path so cleanup can find exactly the rows created by that run.
- Never print raw authenticated response bodies. Print case names, mismatch paths, and stable hashes of compared values.
- Run the successful write case after read cases. Do not run other matrix cases concurrently with it.
- For live mutable reads, retry a mismatched read pair up to two times. Use this only for `get_account_state` and `admin_list_applications`. Any persistent mismatch remains a failure.
- Keep exact comparison for initialize, tools/list, error shape, and batch ordering.

### Authenticated shadow matrix

| Case | Credential | Operation | Pass condition |
| --- | --- | --- | --- |
| `authed-initialize` | valid OAuth user token | `initialize` | Same successful initialize result, modulo existing volatile fields |
| `authed-tools-list` | valid OAuth user token | `tools/list` | Same 11 public tools and schemas |
| `authed-account-state` | dedicated non-write user token | `tools/call get_account_state` | Same non-error tool result. One retry pair is allowed for mutable upstream state |
| `user-cannot-see-admin` | valid OAuth user token | `tools/call admin_list_applications` | Same `Unknown tool` JSON-RPC error |
| `free-write-denied` | dedicated non-write Free token | `tools/call update_delivery_preferences` with valid off values | Same upstream authorization failure inside the tool result |
| `authed-write-suggestion` | dedicated write-account token | `tools/call suggest_opportunity` with the unique run fixture | Both return the same accepted response. Exactly two pending rows exist for the run: one written through Node and one through Rust |
| `admin-tools-list` | valid admin bearer | `tools/list` | Same 14 tools and schemas |
| `admin-read` | valid admin bearer | `tools/call admin_list_applications` | Same non-error tool result. Output comparison uses hashes, not raw entries. One retry pair is allowed for mutable upstream state |
| `admin-precedence` | valid OAuth user token while admin bearer is configured | `tools/list` | The OAuth caller still receives 11 public tools |
| `authed-batch` | valid OAuth user token | batch `[initialize, tools/list]` | Same batch ordering and body shape |

Existing unauthenticated cases stay in the matrix: missing token, garbage token, evil origin, protected-resource metadata, and unauthenticated batch behavior.

Implement the approved metadata decision exactly: keep the direct-service comparison in output but exclude it from the gate. Add a gated check of `https://startfund.ironvale.llc/.well-known/oauth-protected-resource` before and after cutover.

### Write fixture and cleanup

Fixture input:

```json
{
  "type": "Other",
  "name": "MCP shadow test <run-id>",
  "url": "https://example.com/mcp-shadow/<run-id>",
  "region": "Global",
  "deadline": "",
  "amount": null,
  "currency": "USD",
  "description": "Automated MCP cutover parity fixture. Reject after comparison.",
  "email": ""
}
```

Write quota budget:

- Use dedicated Free accounts that submit nothing else that UTC day.
- The pre-cutover matrix consumes exactly two submissions from `MCP_CONTRACT_WRITE_TOKEN`: one through Node and one through Rust.
- The post-cutover smoke consumes exactly one submission from the separate `MCP_CUTOVER_WRITE_TOKEN`.
- If a write case fails, stop. Count rows for the run before any retry. Retry at most once after a minute boundary and only with a new run ID.
- Daily soak probes are read-only. They must not run `suggest_opportunity` or any other mutating tool.

After the run, use read-only production SQL to find rows where `json_extract(data,'$.url')` contains the run ID. Exactly two IDs must exist for the pre-cutover matrix. Reject those two IDs through the existing admin review API. Do not approve them. Do not delete rows directly unless the user explicitly approves a separate database mutation.

Gate: the matrix is empty of undocumented differences with `MCP_SHADOW_WRITE=1`. The negative control still fails when the Rust URL is replaced by a mismatched mock.

## Task M2-3: smoke and probe script

Goal: create `scripts/mcp-cutover-smoke.mjs` before any traffic move.

Required behavior:

1. Run unauthenticated, user, write, and admin checks against a supplied MCP URL.
2. Parse JSON-RPC responses. Treat `error` or `result.isError: true` as failure even when HTTP status is 200.
3. Measure initialize and `get_account_state` latency. Use three warm-up requests, then 20 serial samples per operation. Record mean, p95, failures, client location, git SHA, deployment URL, and time window.
4. Redact tokens and user data. Output stable hashes and status summaries only.
5. Support a probe mode that exits nonzero after any failed check. Probe mode must be usable in a repeated local loop during the first hour after cutover.
6. Include a negative control against a mock that returns HTTP 200 with `result.isError: true`. The control must fail.

Gate: baseline output exists for Node before cutover, and the negative control fails as expected.

## Task M2-4: admin credential configuration

Goal: enable the already implemented admin path on both services without changing traffic.

Operations, each requiring explicit approval:

1. Copy the production `RADAR_ADMIN_TOKEN` value into `MCP_ADMIN_TOKEN` on Railway service `mcp`.
2. Copy the same value into `MCP_ADMIN_TOKEN` on Railway service `mcp-rust`.
3. Redeploy or restart both services if Railway does not do so automatically.
4. Verify by behavior only: admin `tools/list` returns 14 tools on both services. Do not expose the token and do not rely on Rust `/health` for admin posture because Rust intentionally hides it.

Rollback for this step: remove `MCP_ADMIN_TOKEN` from `mcp-rust` first. Keep `mcp` unchanged if the operator wants the Node admin path available. Redeploy only the changed service.

## Task M2-5: real-client streamable HTTP smoke matrix

Goal: prove that real MCP hosts can use the Rust transport before the public flip.

Use current client versions at execution time. Record exact versions and whether each host used CIMD, DCR, or a manual bearer.

| Host | Endpoint before cutover | Auth path | Required operations | Pass condition |
| --- | --- | --- | --- | --- |
| MCP Inspector | `https://mcp-rust-production.up.railway.app/mcp` | manual bearer or OAuth discovery, depending on current support | initialize, tools/list, `get_account_state` | All complete without transport or framing errors |
| Claude Desktop | direct Rust URL first | OAuth if accepted, manual bearer as fallback | connect, initialize, tools/list, `get_account_state` | All complete. Record any canonical-resource warning exactly |
| Cursor | direct Rust URL first | OAuth if accepted, manual bearer as fallback | connect, initialize, tools/list, `get_account_state` | All complete. Record any canonical-resource warning exactly |
| MCP Inspector | preview gateway URL | manual bearer | initialize, tools/list, `get_account_state` | All complete through Vercel to Rust |
| Claude Desktop | preview gateway URL if static headers are supported | manual bearer | connect, initialize, tools/list, `get_account_state` | All complete through Vercel to Rust |
| Cursor | preview gateway URL | manual bearer | connect, initialize, tools/list, `get_account_state` | All complete through Vercel to Rust |
| Claude Desktop | `https://startfund.ironvale.llc/mcp` after cutover | OAuth | reconnect, initialize, tools/list, `get_account_state` | All complete through the public gateway |
| Cursor | `https://startfund.ironvale.llc/mcp` after cutover | OAuth | reconnect, initialize, tools/list, `get_account_state` | All complete through the public gateway |

If a host rejects the direct Rust URL only because the canonical resource is the public gateway URL, repeat the direct test with a manually supplied bearer token. That isolates streamable HTTP transport behavior. The canonical OAuth discovery path is still mandatory after the flip.

Client write coverage stays in the scripted matrix. Do not create test suggestions from interactive hosts.

## Task M2-6: mandatory preview full-path rehearsal

Goal: test Vercel-to-Rust behavior before production traffic moves.

1. Configure `MCP_UPSTREAM_URL=https://mcp-rust-production.up.railway.app/mcp` for a preview environment.
2. Deploy the current `main` SHA to that preview.
3. Confirm that the preview has the auth environment needed to issue and verify bearer tokens. If it does not, use manual bearer forwarding only and record that limitation.
4. Run the smoke script against the preview URL.
5. Run the preview rows of the real-client matrix.
6. Rehearse rollback by changing the preview value back to the Node URL and redeploying preview.

Gate: preview smoke passes, at least one real client passes through preview, and preview rollback returns to Node. If a complete preview cannot be configured, stop and ask the user whether to build a separate canary path or accept the risk explicitly. Do not treat direct Rust tests as a substitute.

## Task M2-7: explicit rollback target and Node baseline

Goal: make rollback explicit and measure Node before moving traffic.

1. Record the current `main` git SHA.
2. Add production `MCP_UPSTREAM_URL=https://mcp-production-e2dfd411.up.railway.app/mcp` in Vercel. This matches the code default, but the deployment can still include other environment or platform changes. Record the exact git SHA and deployment URL.
3. Redeploy production and verify the public gateway still returns the pinned unauthenticated challenge.
4. Run read-only shadow cases. Do not repeat the successful write here unless a service changed.
5. Capture the Node baseline with `scripts/mcp-cutover-smoke.mjs` through `https://startfund.ironvale.llc/mcp`, not through the direct Railway service. Use the measurement rules from M2-3 and record the client location. Post-cutover comparisons must use the same public path and client location.

Gate: the explicit Node variable is live, the baseline is recorded, and rollback is one variable value change plus one production redeploy.

## Task M2-8: production cutover

Only after explicit approval:

1. Set production `MCP_UPSTREAM_URL=https://mcp-rust-production.up.railway.app/mcp`.
2. Create a new production deployment. Follow Vercel's current deployment flow for changed environment values.
3. Wait for `Ready`.
4. Within five minutes, run the public smoke matrix:
   - unauthenticated initialize returns the pinned 401 challenge
   - public protected-resource metadata returns the pinned shape
   - OAuth initialize succeeds
   - OAuth tools/list returns 11 public tools
   - OAuth `get_account_state` succeeds
   - one `suggest_opportunity` write succeeds with `MCP_CUTOVER_WRITE_TOKEN` and a new run ID
   - exactly one new pending row exists for the post-cutover run and is rejected after verification
   - admin tools/list returns 14 tools
   - admin `admin_list_applications` succeeds
   - Claude Desktop and Cursor connect through the public gateway
5. Record the git SHA, deployment URL, Railway deployment IDs, smoke output hashes, and operator approval in `HANDOFF-NEXT.md`.

Immediate rollback triggers:

- any public smoke failure
- two consecutive probe rounds with gateway 5xx, JSON-RPC `error`, or tool `result.isError: true`
- OAuth sign-in or refresh failure in either real host
- admin path failure
- p95 latency above 2x the recorded Node baseline for two consecutive probe rounds
- evidence that write calls reach the app twice or not at all

## Task M2-9: rollback

Rollback is the first response to a trigger. Do not debug while production remains broken.

1. Set production `MCP_UPSTREAM_URL=https://mcp-production-e2dfd411.up.railway.app/mcp`.
2. Create a new production deployment.
3. Wait for `Ready`.
4. Run the same public smoke matrix.
5. Keep `mcp-rust` hot for diagnosis. Do not redeploy or delete it during rollback.
6. Write the incident note before any second cutover attempt.

## Task M2-10: one-week soak

For seven days after cutover:

- Run probe mode every 5 minutes during the first hour after cutover.
- Run the smoke script at least once per day after that and after every relevant deploy.
- Check Vercel function errors for the gateway route.
- Check Railway deployment status, metrics, and runtime logs for `mcp-rust`.
- Compare latency with the recorded Node baseline.
- Track OAuth refresh failures reported by hosts.
- Track upstream 401, 403, and 5xx rates. A rise in caller-visible 401 or 403 can mean audience or forwarding regression even when infrastructure stays green.

Pass criteria:

- zero unexplained 5xx responses
- zero rollback-triggering smoke failures
- no reproducible OAuth or refresh regression
- p95 latency not worse than 1.5x the Node baseline unless a documented upstream cause explains it
- Node service still hot and undeleted

After seven clean days, write a closeout note. Decommissioning the Node service is a separate destructive action and needs explicit approval.

## Pull request sequence

1. PR M2-1: OAuth client scope readiness, focused tests, and token helper script.
2. PR M2-2: authenticated shadow harness, write fixture, cleanup runbook, and negative control.
3. PR M2-3: smoke/probe script and negative control.
4. Documentation PR: authenticated shadow evidence, redacted hashes, client matrix evidence, and preview evidence.
5. No-code operational cutover record in `HANDOFF-NEXT.md` after approval and execution.
6. Final documentation PR after the one-week soak.

## Explicitly not in this slice

- No protocol work from M3.
- No deletion of Node `mcp-server/` code.
- No stdio replacement work from M4.
- No redesign work.
- No production traffic move before the authenticated matrix, write gate, probe script, host matrix, and preview rehearsal pass.
