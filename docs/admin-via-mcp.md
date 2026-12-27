# Admin actions over MCP

The remote MCP server exposes three operator tools. They mint beta invite codes, list beta applications, and whitelist one email. A normal user token cannot use them.

Written against `origin/main` at `6495955`. Code claims cite `path:line` from that content. Anything marked VERIFIED was run in this checkout on 2026-12-02. Deployment facts are REPORTED or UNVERIFIED.

## Credential

The MCP gate reads a second credential, `MCP_ADMIN_TOKEN` (`mcp-server/auth.mjs:58`). Set it on the MCP server to the same value as the app's `RADAR_ADMIN_TOKEN`.

The gate accepts the bearer and the server forwards that same token upstream (`mcp-server/server.mjs:16-21`). The app checks it again in `isAdmin` (`lib/admin.ts`). In the browser, a signed-in account with a verified email in `ADMIN_EMAILS` can use the operator pages without the token; over MCP the token is still needed. If the two values differ, the gate accepts the token and the admin route answers 404. Set both values from one secret.

The compare hashes both sides and uses a timing-safe compare (`mcp-server/auth.mjs:26-31`, `mcp-server/auth.mjs:176`). No token appears in `/health`, in a log line, or in a tool response (`mcp-server/server.mjs:45`).

`GET /health` now reports `adminAuth: boolean`. It is true when `MCP_ADMIN_TOKEN` is set (`mcp-server/server.mjs:45`). Use it as the first deployment check.

## Precedence

The gate picks one mode at startup (`mcp-server/auth.mjs:62`):

| Order | Condition | `gate.mode` | Credential |
| --- | --- | --- | --- |
| 1 | `OAUTH_ISSUER` set | `oauth` | `Authorization: Bearer <jwt>`, or the admin bearer as a fallback |
| 2 | `OAUTH_ISSUER` unset, `MCP_ADMIN_TOKEN` set | `admin` | `Authorization: Bearer <MCP_ADMIN_TOKEN>` |
| 3 | Both unset, `MCP_SHARED_SECRET` set | `shared-secret` | `x-mcp-token: <secret>` |
| 4 | All unset | `open` | None |

In OAuth mode the admin bearer is a fallback. The gate tries the JWT first. If the JWT check fails and the bearer equals `MCP_ADMIN_TOKEN`, the caller becomes `admin` (`mcp-server/auth.mjs:195-199`). OAuth keeps precedence: a verified JWT is always caller `oauth`, never `admin`.

The gate result carries a `caller` value: `oauth`, `admin`, `shared-secret`, or `open` (`mcp-server/auth.mjs:169-170`). Both `oauth` and `admin` forward the caller's own token upstream. `shared-secret` and `open` use `STARTFUND_API_KEY` (`mcp-server/server.mjs:16`).

When `MCP_ADMIN_TOKEN` is set and `OAUTH_ISSUER` is not, the shared secret is not accepted. The gate is in `admin` mode, and `x-mcp-token` is ignored. Do not set `MCP_ADMIN_TOKEN` on a server that still serves shared-secret clients. INFERRED from `mcp-server/auth.mjs:62` and `mcp-server/auth.mjs:178-185`.

## Set MCP_ADMIN_TOKEN on Railway

REPORTED: the remote MCP server runs as Railway project `startfund-mcp`, service `mcp`. Neither name is in this checkout. `docs/mcp.md` records the same names as REPORTED. Check both in the Railway dashboard.

1. Open the Railway project and the MCP service.
2. Open the Variables tab.
3. Add `MCP_ADMIN_TOKEN`. Use the same value as the app's `RADAR_ADMIN_TOKEN`. Store it as a secret.
4. Redeploy or restart the service. The container reads the variable at startup (`mcp-server/auth.mjs:50-58`).
5. Call `GET https://<mcp-host>/health`. It must show `"adminAuth":true`. `"auth"` must still be `"oauth"` on the deployed server, because `OAUTH_ISSUER` is set there.
6. Call one admin tool with `{"count":1}`. A 404 means the two tokens differ. A 401 means the gate rejected the bearer.

UNVERIFIED: the Railway dashboard path, the project and service names, and the deployed values. The repository has no Railway configuration file.

## Tools

| Tool | Arguments | Upstream call |
| --- | --- | --- |
| `admin_create_invites` | `{ count?: integer, 1 to 10 }`, default 1 | `POST {upstream}/api/admin/invites`, once per code (`scripts/mcp-protocol.mjs:54-63`) |
| `admin_list_applications` | none | `GET {upstream}/api/admin/waitlist` (`scripts/mcp-protocol.mjs:64-67`) |
| `admin_whitelist_candidate` | `{ email }`, required | `POST {upstream}/api/admin/whitelist` (`scripts/mcp-protocol.mjs:68`) |

The tool specs are in `scripts/mcp-protocol.mjs:17-25`. The `specs` array appends them at `scripts/mcp-protocol.mjs:33`. The dispatch is at `scripts/mcp-protocol.mjs:85`. Every admin call sends `x-startfund-client: mcp`, `content-type: application/json`, and `authorization: Bearer <caller token>` (`scripts/mcp-protocol.mjs:38-42`).

Each tool description names the admin bearer and says that a normal user token is rejected.

### admin_create_invites

Schema:

```json
{"type":"object","properties":{"count":{"type":"integer","minimum":1,"maximum":10}},"additionalProperties":false}
```

It calls the invite route once per code and returns `{ codes: [{ code, expiresAt }], requested }`. A `count` that is not an integer from 1 to 10 is rejected before any request.

```sh
export MCP_ENDPOINT="https://<mcp-host>/mcp"
export MCP_ADMIN_TOKEN="<same value as RADAR_ADMIN_TOKEN>"

curl -s -X POST "$MCP_ENDPOINT" \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $MCP_ADMIN_TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"admin_create_invites","arguments":{"count":2}}}'
```

The result body puts the answer in `result.content[0].text` as a JSON string. The text is:

```json
{"codes":[{"code":"<code-1>","expiresAt":"2026-07-01T00:00:00.000Z"},{"code":"<code-2>","expiresAt":"2026-07-01T00:00:00.000Z"}],"requested":2}
```

VERIFIED locally: two codes, two `POST /api/admin/invites` calls, each with the caller's bearer. `expiresAt` is an ISO timestamp, and an invite lives for 30 days (`lib/beta-auth.ts:5`, `lib/beta-auth.ts:41`).

### admin_list_applications

Schema:

```json
{"type":"object","properties":{},"additionalProperties":false}
```

It returns the `entries` array from `GET /api/admin/waitlist` (`app/api/admin/waitlist/route.ts:6`). The array is the `result.content[0].text` JSON string.

```sh
curl -s -X POST "$MCP_ENDPOINT" \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $MCP_ADMIN_TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"admin_list_applications","arguments":{}}}'
```

Text shape:

```json
[{"email":"builder@example.com","createdAt":"2026-12-02T15:24:48.639Z","applied":true}]
```

The app query is capped at 200 entries, newest first (`lib/waitlist.ts:14-19`). On a large waitlist this is a floor, not a total. `applied` is true when that email also has a beta application.

VERIFIED locally over a real app and MCP server: one stored entry returned with `email`, `createdAt`, and `applied`.

### admin_whitelist_candidate

Schema:

```json
{"type":"object","properties":{"email":{"type":"string","maxLength":254}},"required":["email"],"additionalProperties":false}
```

It returns the admin route body verbatim. On success the route answers 201 with `{ code, expiresAt, emailed }` (`app/api/admin/whitelist/route.ts`). A repeat call for the same email makes a new code, ends the old one and sends the email again.

```sh
curl -s -X POST "$MCP_ENDPOINT" \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $MCP_ADMIN_TOKEN" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"admin_whitelist_candidate","arguments":{"email":"builder@example.com"}}}'
```

Text shape:

```json
{"code":"<code>","expiresAt":"2026-07-01T00:00:00.000Z","emailed":true}
```

The app sends the email only when `RESEND_API_KEY` and `RADAR_EMAIL_FROM` are set (`app/api/admin/whitelist/route.ts:13-16`). Otherwise `emailed` is false and the operator sends the code by hand.

VERIFIED with an injected fetch in `tests/mcp-admin-tools.test.ts`: right path, right bearer, right JSON body, and the route body returned unchanged. UNVERIFIED: a live call against a deployed app. The app route has its own tests (`tests/whitelist.test.ts`).

## Errors

| Symptom | Cause | Where |
| --- | --- | --- |
| 401 with JSON-RPC error `-32001` and message `Unauthorized` | No bearer in admin mode | `mcp-server/auth.mjs:187-190` |
| 401 with `error="invalid_token"` and message `Invalid token` | Wrong bearer in any bearer mode | `mcp-server/auth.mjs:189` |
| Tool result `isError: true`, text `Startfund HTTP 404` | The upstream route rejected the bearer. A normal user token does this | `scripts/mcp-protocol.mjs:46`, `app/api/admin/invites/route.ts:6` |
| Tool result `isError: true`, text `Enter a valid email address.` | The email failed route validation | `app/api/admin/whitelist/route.ts:26-27` |
| Tool result `isError: true`, text `count must be an integer from 1 to 10` | Bad `count`. No request was sent | `scripts/mcp-protocol.mjs:56` |

If an invite create fails partway, earlier codes already exist. The tool returns the error and does not undo them. INFERRED from the loop at `scripts/mcp-protocol.mjs:58-61`.

## Warning

An admin bearer over MCP can mint beta invites and send email to a candidate. It is the app operator token, so the same value also unlocks `/api/admin/*` directly.

- Never share it with an evaluator. Give them a beta invite code instead.
- Never put it in a public client config, a screenshot, a demo recording, or a repository.
- Keep it only in the MCP server environment and in your own client config for the admin client.
- If it leaks, rotate `RADAR_ADMIN_TOKEN` and `MCP_ADMIN_TOKEN` together and restart the MCP service. One value alone does not work.
- The public gateway forwards `authorization` unchanged (`app/mcp/route.ts:10-16`), so an admin bearer works through the app domain too. The token is then a live credential on the public endpoint. INFERRED from the gateway code; no admin call through the public domain was made for this change.

## What is verified

VERIFIED in this checkout:

- The admin bearer passes the gate and a wrong bearer is rejected, including constant-time compare behavior.
- OAuth takes precedence, and the admin bearer is accepted only after a failed JWT check.
- All three tools forward to the right path with the caller's bearer, checked with an injected fetch.
- A non-admin OAuth token calling an admin tool forwards its own token, and the route answer is 404.
- The tool list has the six public tools and the three admin tools.
- The two protocol copies are byte identical.
- No token appears in `/health`, in a log line, or in a tool response.
- `admin_create_invites` and `admin_list_applications` over a real HTTP MCP server against the real local app. Two codes were minted and listed.

UNVERIFIED:

- The deployed `/health` values and the live Railway variables.
- The live `admin_whitelist_candidate` call against a deployed app.
- Any production deployment of this change.

## Least confident decisions

1. The precedence reading. The gate accepts the admin bearer in OAuth mode only after the JWT check fails, and admin mode outranks the shared secret. A different reading would check the admin bearer first, or keep the shared secret as a fallback. The code and tests pin the current reading.
2. The `admin_list_applications` return shape. It returns the entries array, not `{ entries }`. The other two tools wrap or return an object. A client that expects an object will misread it.
3. The claim that the whitelist tool returns the route body verbatim. That holds on 2xx. On a 4xx or 5xx the tool reports `isError` with the route's `error` text or `Startfund HTTP <status>`, not the raw body.
4. The Railway project and service names, taken as REPORTED from `docs/mcp.md`.
