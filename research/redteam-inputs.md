# Startfund MCP tool-input red-team report

Date: 2026-12-14 UTC
Primary target: `https://startfund.ironvale.llc/mcp`
Comparison target: `https://mcp-rust-production.up.railway.app/mcp`

## Method and limits

- VERIFIED: Used 80 of the allowed 120 HTTP requests. All calls were serial POST requests to `/mcp`.
- VERIFIED: Sent `initialize`, then `tools/list`, on both targets. Both returned HTTP 200 and exactly 11 public tools.
- VERIFIED: The OAuth test token was valid during the run. No token value or user identifier is included here.
- VERIFIED: `suggest_opportunity` used only `name="REDTEAM-PROBE"` and `url="https://example.com/redteam"`. Three payload variants were attempted. Two succeeded.
- VERIFIED: Live tool names differ from the planning names. `search_funding`, `analyze_company`, and `update_delivery_preferences` are the exposed equivalents.
- VERIFIED: Tool-call failures commonly returned HTTP 200 with `result.isError=true`. The evidence below states both layers.

## Findings

| Severity | Tool | Input class | Expected | Actual | Evidence |
|---|---|---|---|---|---|
| Medium | All tools | Declared JSON Schema enforcement and mass assignment | Wrong types and undeclared fields should fail at the MCP boundary. | The MCP layer accepted undeclared fields and several wrong types. It then forwarded or coerced them. Unknown fields did not grant a verified privilege change. | VERIFIED: Gateway HTTP 200 for `search_funding` with `unexpected` field, seq 12. HTTP 200 and search results for `limit:"1"`, seq 15. HTTP 200 and 14 matches for `recommend` with `unexpectedTop`, seq 59. HTTP 200 and 14 matches for nested `profile.isAdmin`, seq 76. Source: `crates/startfund-mcp/src/main.rs:58-72` dispatches arguments without an input-schema validation step. |
| Medium | `search_funding`, `get_funding_updates` | Type confusion | Schema types should be enforced, or invalid values should fail closed. | Values were converted into strings. `null` became `"null"`. Arrays became comma-joined strings. Objects became `"[object Object]"`. Numeric strings passed numeric checks. | VERIFIED: `q:null` returned HTTP 200 with 0 opportunities, seq 16. `q:["climate","grant"]` returned HTTP 200 with `totalOpportunities=100`, seq 17. `q:{"$gt":""}` returned HTTP 200 on both targets, seq 10 and 63. `limit:"1"` returned events on both targets, seq 48 and 71. Source: `crates/startfund-mcp/src/upstream.rs:286-303`. |
| Medium | `tools/call` envelope | Malformed `arguments` object | A non-object `arguments` value should be rejected consistently. | Gateway accepted `arguments:[]` and `arguments:null`, then ran the default `search_funding` query. Rust accepted `arguments:null` the same way, but rejected `arguments:[]` with a JSON-RPC error. | VERIFIED: Gateway `arguments:[]` returned HTTP 200 and 24 opportunities, seq 77. Gateway `arguments:null` returned HTTP 200 and 24 opportunities, seq 78. Rust `arguments:null` returned HTTP 200 and 24 opportunities, seq 80. Rust `arguments:[]` returned HTTP 200 with JSON-RPC error `-32601`, seq 79. |
| Low | `suggest_opportunity` | Stored XSS payload in `description` | Active markup should be rejected or encoded before persistence. | The service accepted a description containing `<script>`, an `onerror` image payload, template markers, RTL override, and a zero-width character. Two equivalent submissions succeeded, one through each target. No live admin execution was verified. | VERIFIED: Gateway returned HTTP 200 with nested `{"ok":true}`, seq 61. Rust returned HTTP 200 with nested `{"ok":true}`, seq 62. Source stores parsed input as JSON without HTML encoding at `lib/suggestions.ts:7-25`. The reviewed admin UI renders `item.description` as a React text child, not raw HTML, at `app/admin/review-queue.tsx:34-38`. |
| Low | `search_funding` | Oversized text input | `q.maxLength=120` should fail fast at the MCP layer. | A 10 KB string reached the upstream validator and failed generically. A 100 KB string became an oversized upstream GET and produced a nested HTTP 414. | VERIFIED: 10 KB `q` returned HTTP 200 with `isError=true` and `Invalid catalog query`, seq 19. 100 KB `q` returned HTTP 200 with `isError=true` and `Startfund HTTP 414`, seq 20. |
| Info | `analyze_company` | SSRF-like URLs | Private IP, file, and localhost inputs should not be fetched. | All three probe strings returned the same safe user-facing message. No fetch evidence was observable from the client. Timing stayed under 2 seconds. | VERIFIED: `http://169.254.169.254/` HTTP 200, seq 55 and 67. `file:///etc/passwd` HTTP 200, seq 56. `http://localhost:3000` HTTP 200, seq 57. Source blocks non-HTTPS, credentials, ports, literal IPs, and internal TLDs at `lib/company.ts:14-20`, then blocks private resolved addresses at `lib/company.ts:24-27`. |
| Pass | `search_funding`, `recommend`, `draft_outreach` | SQL, NoSQL, and template markers | Treat payloads as data, not operators or templates. | No SQL error, NoSQL operator behavior, or template evaluation was observed. `{{7*7}}` and `${7*7}` did not produce an observed `49` in tool errors or reflected output. | VERIFIED: SQL metacharacters returned HTTP 200 and normal catalog JSON, seq 8. Template markers returned HTTP 200 and normal catalog JSON, seq 9. NoSQL object returned HTTP 200 but was string-coerced, seq 10 and 63. Injection-bearing `recommend` profile returned HTTP 200 and the same 14-match shape as control, seq 58 and 59. `draft_outreach` injection ID returned `Listing not found. Scan again.`, seq 60 and 70. |
| Pass | `recommend`, `funding_report`, `draft_outreach`, `get_funding_updates`, `share_report` | Boundary and malformed inputs | Invalid ranges, enums, dates, IDs, and types should be rejected. | Upstream Zod or route validation rejected the tested invalid values with generic messages. | VERIFIED: Negative and huge search limits failed, seq 13 and 14. Negative, zero, and over-limit raise amounts failed, seq 31-33. Negative and string team sizes failed, seq 29-30. Malformed profile email failed, seq 34. Invalid report query object, kind, and region failed, seq 39-41. Bad update cursor, limit, and type values failed, seq 43-50. Malformed `requestId` failed, seq 51 and 72. |
| Pass | `suggest_opportunity` | Malformed email | Invalid `email` should reject without storing a suggestion. | The malformed-email variant returned the generic suggestion validation error. | VERIFIED: HTTP 200 with `isError=true` and `Check the opportunity details, including the official HTTPS URL.`, seq 75. Source validates `email` with Zod at `lib/suggestions.ts:19`. |
| Pass | Multiple tools | Error leakage | Errors should not expose paths, SQL fragments, stack traces, or upstream hostnames. | Observed errors were short generic strings. The only upstream implementation detail was `Startfund HTTP 414`; it did not name a host or path. | VERIFIED: Error samples in seq 11, 13, 14, 18-50, 52-54, 60, 66, 69, 70, 72-75, and 79 contained no internal file path, SQL fragment, stack trace, or upstream hostname in the exposed text. |
| Blocked | `update_delivery_preferences` | Valid and malformed preference objects | Reach schema validation and test mutation handling. | The Premium gate ran before preference validation. Both valid and type-confused calls returned the same Premium-required error, so input validation could not be reached with this token. | VERIFIED: Gateway HTTP 200 with `isError=true` and `Premium is required for newsletters and funding alerts.`, seq 52-53. Rust parity result, seq 73. Source gate order: `app/api/digest/route.ts:35-52`. |
| Blocked | `suggest_opportunity` | Negative amount and year-1800 deadline as separate variants | Exercise each boundary independently. | Not run separately because the authorized test allowed only three distinct `suggest_opportunity` variants. Related bounds were covered by the accepted year-3000 date, accepted maximum amount, accepted `null` amount, and malformed-email rejection. | VERIFIED scope decision: seq 61, 62, and 75 used the three variants. |

## Positive handling confirmed

- SQL metacharacters were treated as query text in `search_funding`. No SQL error or bypass evidence was observed. VERIFIED: seq 8.
- NoSQL object syntax did not execute as an operator. It was coerced to text or rejected later. VERIFIED: seq 10, 18, 63, and `crates/startfund-mcp/src/upstream.rs:295-303`.
- Template markers were not evaluated in observed responses. VERIFIED: seq 9, 59, 60, 68, and 70.
- SSRF-like company inputs were rejected by URL policy before the fetch path. VERIFIED: seq 55-57 and 67. Source: `lib/company.ts:14-27`.
- Oversized and malformed profile fields were rejected by upstream validation. VERIFIED: seq 27-35.
- Suggestion email validation rejected a malformed address. VERIFIED: seq 75.
- The current admin review component uses React text rendering for `name`, `description`, and `email`. This escapes those values by default. VERIFIED source: `app/admin/review-queue.tsx:34-38`.

## Gateway versus Rust parity

- VERIFIED: Both targets returned HTTP 200 for `initialize` and `tools/list`. Neither returned an `mcp-session-id` header in the captured responses.
- VERIFIED: Both expose the same 11 tool names in the same order.
- VERIFIED: Canonical tool-schema hashes differ. Gateway: `a8b947c8e2a1cbe0a86e3aa30f50db812101b0dfb00cf85bb5e7201da3483d73`. Rust: `a34fb2640ba0ccffacdefbffd5f0e22c0768e230d7c54a749445e507a4163acc`.
- VERIFIED: Rust advertises `share_report.requestId` with `format:"uuid"`. Gateway omits `requestId`. Both still passed the malformed hidden field to the app and got the same generic validation error, seq 51 and 72.
- VERIFIED: `draft_outreach` and `share_report` descriptions differ between targets. INFERRED: The differences indicate deployment or generated-spec drift.
- VERIFIED: Gateway responses carry `x-startfund-via: gateway`. Direct Rust responses do not.
- VERIFIED parity match: NoSQL object coercion, numeric-string limits, extra fields, SSRF rejection, suggestion acceptance, delivery Premium gate, malformed `requestId`, and generic tool errors behaved the same on both targets.
- VERIFIED parity mismatch: `tools/call` with `arguments:[]` ran default `search_funding` through the gateway, seq 77, but returned JSON-RPC `-32601` through Rust, seq 79.
- INFERRED: The gateway proxies a different configured upstream than the manually supplied comparison host. The gateway code defaults to `https://mcp-production-e2dfd411.up.railway.app/mcp` at `app/mcp/route.ts:5-6`, while the comparison target was `https://mcp-rust-production.up.railway.app/mcp`.

## Residual risk notes

1. Enforce each tool's advertised `inputSchema` at the MCP boundary, including `additionalProperties:false`, before forwarding.
2. Fail closed on non-object `arguments` instead of treating `null` or arrays as `{}`.
3. Remove JS-style coercion in `query_pairs` or restrict it to declared scalar types.
4. Reject oversized `q` before converting the tool call into a GET URL.
5. Keep HTML markup out of stored suggestion fields, or document that every consumer must render it as escaped text.
6. Keep the gateway and Rust tool-spec artifacts in one deployment lockstep check.
