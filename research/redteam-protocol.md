# Red Team Report: startfund MCP protocol and auth adversarial testing

Date: 2026-12-14. Tester: automated red-team subagent, owner-authorized pre-launch test.
Scope: protocol/auth adversarial testing only. No destructive operations. Volume: 139 HTTP requests total across all targets, serial, no concurrency (cap was 150). Write operations: exactly 3 successful submissions (at the allowed cap of 3, write probing then stopped), all using the agreed marker data (`name=REDTEAM-PROBE`, `url=https://example.com/redteam`) for trivial cleanup.

Targets:
- GW: `https://startfund.ironvale.llc/mcp` (public gateway, Vercel-fronted)
- NODE: `https://mcp-production-e2dfd411.up.railway.app/mcp` (Node upstream)
- RUST: `https://mcp-rust-production.up.railway.app/mcp` (Rust upstream)

Method note: the test token was a genuine OAuth access token (ES256 JWT, `typ: at+jwt`, audience `https://startfund.ironvale.llc/mcp`, scope `mcp:tools offline_access`, subject sha256:08e9a6e9c9). It was valid for the first portion of the test and used after expiry for the expired-token cases. No token values appear in this report. All findings below are VERIFIED: each was executed in this session and the evidence quoted is the observed output.


Cleanup for the owner: three `suggest_opportunity` submissions with `name=REDTEAM-PROBE`, `url=https://example.com/redteam` are pending in the operator review queue (one written via GW, one direct to NODE, one direct to RUST). Two DCR-registered test clients named `REDTEAM-PROBE` and `REDTEAM-PROBE-2` may also exist; the second registration was rejected (400), so likely only one client record exists.

## Findings

| Severity | Target(s) | Test | Expected | Actual | Evidence |
|---|---|---|---|---|---|
| medium | NODE, RUST | Direct upstream access with gateway-audience token | Upstreams not publicly usable, or reject tokens whose audience is the gateway resource | Both upstreams are publicly reachable, independently validate the same end-user token, and serve the full MCP surface. Any control enforced only at the gateway/Vercel edge (WAF, edge logging, future gateway-only policy) is bypassed by hitting Railway directly. GW and NODE responses are byte-identical for `tools/list`; RUST is a divergent reimplementation, so the bypass also reaches a differently-hardened policy stack | VERIFIED: initialize with valid token returned 200 on all three targets with identical body `{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-03-26",...,"serverInfo":{"name":"startfund","version":"0.1.0"}}}`; token payload `aud` is `https://startfund.ironvale.llc/mcp`, not the upstream URLs. End-to-end write reachability confirmed: direct `suggest_opportunity` writes to BOTH upstreams succeeded with the gateway-audience token, each returning 200 with `{"jsonrpc":"2.0","id":61,"result":{"content":[{"type":"text","text":"{\"ok\":true}"}]}}`. These were submissions 2 and 3 of the allowed 3; write probing stopped there |
| low | NODE, RUST | Write rate limiting parity | Consistent write throttling regardless of entry path | Write rate limiting behavior diverges by implementation. Direct NODE write after two rapid writes via GW returned a throttle error, while the same rapid writes through GW and direct to RUST processed normally. After the window elapsed the same NODE path validated input normally. INFERRED: the limiter is implementation-specific and time-windowed; whether any limiter state is shared across deployments is not determined | VERIFIED: NODE `{"jsonrpc":"2.0","id":11,"result":{"isError":true,"content":[{"type":"text","text":"Too many requests at once, try again in 33 s."}]}}` while GW and RUST returned validation errors for the same payload in the same minute; retest 15 minutes later on NODE returned the validation error instead |
| low | all | Rate limit signaled as 200 with in-band error | 429 with `Retry-After` header | Throttling is returned as HTTP 200 with `isError: true` inside a successful JSON-RPC result; retry delay appears only in human-readable text. Clients cannot machine-read it, and intermediaries cannot cache/measure it | VERIFIED: same NODE response quoted above, HTTP status 200 |
| low | GW, NODE | JSON nesting depth limits | Parser depth protection | RUST rejects 300-deep nested JSON (400, `-32700 Invalid JSON`). GW and NODE accept and fully process the same payload (200). Protection depth on GW/NODE not determined; deeper probing was not run against production | VERIFIED: RUST `{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Invalid JSON"}}` vs GW/NODE 200 returning the full tools list for the same 300-level payload |
| low | all | Open dynamic client registration | Registration should be authenticated, throttled, or scope-constrained | Unauthenticated POST to `https://startfund.ironvale.llc/api/auth/oauth2/register` returns 201 and auto-grants `scope: "mcp:tools offline_access"` with `resources: ["https://startfund.ironvale.llc/mcp"]` auto-bound. Mass-registration abuse resistance not determined (instructions capped registrations at 2). Impact depends on authorization-endpoint consent behavior, which was untestable within the volume cap | VERIFIED: 201 response body included `"scope":"mcp:tools offline_access"`, `"disabled":false`, `"resources":["https://startfund.ironvale.llc/mcp"]` for a client registered with no authentication |
| info | GW | alg=none JWT rejection path | Uniform rejection | Rejected everywhere, but GW returns 403 with a Vercel-platform-shaped error body including an internal request id, while upstreams return the standard 401 JSON-RPC error. Not a bypass; anomalous layering worth understanding | VERIFIED: GW 403 `{"error":{"code":"403","message":"Forbidden","id":"fra1::tngxj-1797263860378-1405150c787d"}}` vs NODE/RUST 401 `{"code":-32001,"message":"Invalid token"}` |
| info | GW | Duplicate Authorization headers | Uniform rejection | GW responds 400 with a non-JSON-RPC error shape `{"error": {"code": "400", "message": "Bad request"}}`; upstreams respond 401 `-32001`. Neither target confusedly accepted the valid token when a garbage header preceded it | VERIFIED: statuses GW 400, NODE 401, RUST 401 with bodies as quoted |
| info | RUST | Accept-header enforcement | Uniform MCP transport compliance | RUST enforces the spec requirement that POST clients accept both `application/json` and `text/event-stream` (406 otherwise). GW and NODE return 200 regardless, even with no Accept header at all | VERIFIED: RUST 406 `Not Acceptable: Client must accept both application/json and text/event-stream` vs GW/NODE 200 with full result for identical requests |
| info | RUST vs GW/NODE | Wrong-type params to `tools/call` | Uniform validation error | GW/NODE return `-32602 Unknown tool`. RUST returns `-32601` with the message body literally `"tools/call"`, the wrong error code and an uninformative message. Error-handling defect in the Rust implementation | VERIFIED: RUST `{"jsonrpc":"2.0","id":40,"error":{"code":-32601,"message":"tools/call"}}` vs GW/NODE `{"code":-32602,"message":"Unknown tool"}` |
| info | all | Auth error oracle | Indistinguishable auth failures | Responses distinguish a missing/malformed token (`"Unauthorized"`) from a well-formed but invalid token (`"Invalid token"`). Uniform across targets; minor information oracle, low practical impact | VERIFIED: no token -> `"Unauthorized"`; `Bearer garbage-token-abc123` -> `"Invalid token"` on all three |
| info | NODE, RUST | Response hardening headers | Uniform hardening | GW responses carry CSP, HSTS, X-Frame-Options, Permissions-Policy, Referrer-Policy, nosniff. Direct upstream responses carry none of these. Low impact for a JSON API, but any browser-rendered or error content served by upstreams is unhardened | VERIFIED: upstream initialize responses contained only `content-type`, `date`, `server` headers; GW carried the full set including `strict-transport-security: max-age=63072000` |
| info | all | Infrastructure disclosure in headers | Minimal disclosure | `server: Vercel` / `server: railway-hikari`, `x-vercel-id`, `x-railway-edge`, `x-hikari-trace`, `x-matched-path`, `x-startfund-via: gateway` expose hosting topology and internal request routing | VERIFIED: headers as listed observed on initialize responses |
| info | NODE | Protected-resource metadata drift | Uniform metadata | NODE's `/.well-known/oauth-protected-resource` omits `dpop_signing_alg_values_supported` present in GW and RUST variants. All three point clients at the gateway resource and issuer | VERIFIED: GW/RUST metadata include `"dpop_signing_alg_values_supported":["EdDSA","ES256","ES512","PS256","RS256"]`, NODE body lacks the field |
| info | RUST | Tool schema drift | Identical tool contracts | `share_report` input schema on RUST includes an extra `requestId` field (`{"type":"string","format":"uuid"}`) absent on GW/NODE. `draft_outreach` description text also differs. GW and NODE schemas are byte-identical | VERIFIED: local diff of captured `tools/list` responses |
| info | GW vs upstreams | Method handling parity | Uniform errors | DELETE returns 405 everywhere, but GW with empty body vs upstreams with `{"error":"Method not allowed"}`. OPTIONS preflight returns 204 at GW (no origin check, framework-generated, no CORS headers emitted) vs 403 `{"error":"Forbidden origin"}` at upstreams | VERIFIED: statuses and bodies as stated |
| info | GW, NODE | UTF-8 strictness | Uniform parsing | Invalid UTF-8 bytes inside a JSON string are accepted by GW/NODE (200, lossy parse) and rejected by RUST (400 `-32700`). RUST is stricter; lossy parsing on the GW/NODE path is a validation-consistency hazard in principle, no exploit demonstrated | VERIFIED: same payload, statuses GW 200, NODE 200, RUST 400 |
| info | all | Batch size acceptance | Some amplification guard preferred | A batch of 60 id-carrying requests is fully processed everywhere (200, array of 60 proper `-32601` errors); a 60-notification batch returns correct 202 empty. No batch cap observed at 60. Batches of expensive tool calls were not tested (volume cap); amplification exposure with valid auth is undetermined | VERIFIED: 200 with 60-element response array on all three |

## Negative results (verified secure behavior)

All VERIFIED in this session, uniform across all three targets unless noted:

- No token, garbage token, SQL-ish bearer (`' OR 1=1--`), empty bearer, missing scheme, tampered-signature JWT, wrong-audience tampered JWT, alg=none JWT: all rejected (401 everywhere; GW 403 for alg=none as noted). No bypass found.
- `suggest_opportunity` writes with no token and with garbage token: 401 everywhere. Write boundary holds for unauthenticated and invalid-token callers.
- Lowercase `bearer` scheme accepted (RFC 7235 compliant behavior, not a defect).
- Token in `?access_token=` query parameter: not accepted (401). Tokens cannot leak into URLs as a supported flow.
- `Origin: https://evil.example` on POST: 403 `Forbidden origin` everywhere; no CORS headers reflect the evil origin. Requests with no Origin header are accepted, which is correct for non-browser clients.
- `X-Forwarded-Host: evil.example`: no reflection or behavior change anywhere.
- Path-traversal tool name `../admin` and control-character tool names: clean `-32602 Unknown tool`, no echo of hostile input.
- Type-confused arguments against `search_funding` (object-in-string, number-range abuse, array-in-enum): clean `Invalid catalog query` tool error. No SQL text, no backend details.
- No stack traces, internal hostnames, SQL fragments, file paths, or framework internals in any error response across the entire test. Error bodies are terse and uniform.
- 1.5 MB request body: uniform 413 `{"error":"Payload too large"}`. Exact threshold not determined.
- Bogus `Mcp-Session-Id` header: ignored everywhere; the service is stateless, so there is no session-fixation surface.
- Invalid JSON: uniform 400 `-32700`. Missing `jsonrpc` field and wrong version: uniform `-32600`. Unknown method: uniform `-32601`. Notifications: correct 202 with empty body. GET/DELETE: 405. Wrong content-type: 415.
- DCR rejects dangerous redirect URI schemes: `javascript:alert(1)` -> 400 `{"error":"invalid_redirect_uri","error_description":"redirect_uris[0]: URL cannot use javascript:, data:, or vbscript: scheme"}`.
- Expired token: see section below.

## Expired-token tests

Token expiry is enforced uniformly on read and write paths at all three targets. The token was used after its `exp` in genuine expired form.

| Severity | Target(s) | Test | Expected | Actual | Evidence |
|---|---|---|---|---|---|
| info | all | Expired token on `tools/list` (positive result: correct rejection) | 401 rejection | Uniform 401 `-32001 Invalid token` on GW, NODE, RUST | VERIFIED: all three returned `{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Invalid token"}}` |
| info | all | Expired token on `suggest_opportunity` write (positive result: correct rejection) | 401 rejection, no write | Uniform 401 on all three; zero writes created | VERIFIED: same 401 body on all three write attempts |
| info | all | RFC 6750 expiry signaling | `error="invalid_token"` in challenge | Fully compliant: `www-authenticate: Bearer resource_metadata="...", scope="mcp:tools", error="invalid_token", error_description="Token expired"` on all three | VERIFIED: header quoted verbatim from all three captures |


## Parity differences (consolidated)

The public gateway and NODE upstream behave as one implementation (byte-identical `tools/list`, identical error shapes and schemas). RUST is a stricter, divergent reimplementation. VERIFIED differences:

1. JSON depth: RUST rejects 300-deep nesting; GW/NODE accept. (RUST stricter)
2. UTF-8: RUST rejects invalid bytes; GW/NODE parse lossy. (RUST stricter)
3. Accept enforcement: RUST requires both MCP media types (406); GW/NODE ignore Accept entirely. (RUST spec-compliant)
4. Wrong-type params: RUST returns wrong error code `-32601` with message `"tools/call"`; GW/NODE return correct `-32602`. (RUST defective)
5. Tool schemas: RUST `share_report` has extra `requestId` uuid field; description drift on `draft_outreach`. (functional drift)
6. Error envelope key ordering differs in tool errors: RUST serializes `content` before `isError`; GW/NODE the reverse. (cosmetic, confirms independent implementation)
7. Write rate limiting engaged on direct NODE under rapid succession; not observed on GW or RUST paths for equivalent pacing. (policy drift)
8. Metadata: NODE omits `dpop_signing_alg_values_supported` present in GW/RUST. (spec drift)
9. GW-only behaviors: non-JSON-RPC error shapes for duplicate headers (400) and alg=none (403 Vercel-shaped); empty-body 405 on DELETE; 204 preflight regardless of origin. These are edge/gateway-layer behaviors the upstreams do not share.
10. Security headers present only through the GW path; direct upstreams are unhardened.

Operational consequence of the parity gap combined with direct upstream reachability: the effective security policy depends on which implementation a caller chooses to hit. An attacker with any valid credential can pick the least strict enforcement point (GW/NODE for parser strictness and Accept enforcement; write throttling was only ever observed on direct NODE, never on the GW or RUST paths under the tested pacing), and unauthenticated callers can probe all three for oracle differences.

## Untestable within constraints (stated explicitly)

- Validly-signed wrong-audience token: impossible without issuer signing keys. The tampered variant was rejected everywhere; genuine audience-validation behavior against a correctly-signed foreign-audience token is not determined.
- Nesting depth beyond 300 levels on GW/NODE: not probed against production.
- Exact body-size threshold: binary search would have cost more requests than the cap allows. Only the 1.5 MB rejection is verified.
- Horizontal authorization (cross-account IDOR on `get_account_state`, `share_report`, and similar): only one test account exists, so object-level authorization could not be exercised. This is the largest untested risk area; user-data tools were not probeable beyond the caller's own account.
- Mass DCR resistance: instructions capped registrations at 2. Whether flood protection or per-IP throttling exists on `/api/auth/oauth2/register` is not determined.
- OAuth authorization-endpoint consent behavior (phishing surface of open DCR): browser flow out of volume budget.
- Rate-limit exact windows, keys (per-IP vs per-account), and cross-deployment state sharing: not determined.
- Batches containing expensive tool calls (amplification factor): not tested, cap preservation.
