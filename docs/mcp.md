# Startfund MCP: client and auth guide

To set up Startfund, start with the published guide at `https://startfund.ironvale.llc/SKILL.md` (source: `app/.well-known/_lib/skill.ts`). It helps an agent choose between MCP with sign-in, an API key with the REST API, and the local bridge, and it covers saving the skill and running a weekly check. This document is the longer reference for the MCP server and its authentication.

Startfund exposes fourteen public MCP tools and three operator-only tools over two transports. The stdio bridge runs in a local checkout. The remote HTTP server is the Node implementation in `mcp-server/`, the only MCP implementation, and runs in a Railway container behind the app gateway. The gateway defaults to this Node upstream. The public entrypoint is `https://startfund.ironvale.llc/mcp`, and it is protected by OAuth.

Written against `origin/main` at `bef4245` on 2026-12-02. Every repo claim cites `path:line`. Line references were re-checked against that commit on 2026-12-02. Behavior marked VERIFIED was recorded in this checkout on 2026-12-02; the MCP protocol, auth, and OAuth test subset was re-run for this correction (25 pass, 0 fail). Deployment facts are marked REPORTED or UNVERIFIED. The two billing tools, `create_checkout` and `get_billing_status`, were documented 2026-12-26 against the frozen contract and shipped 2026-12-27 (PRs #193/#194; security hardening #196). Claims about them cite paths; the tool set and endpoint facts were re-verified against production on 2026-12-27.

The remote endpoint is `https://startfund.ironvale.llc/mcp`. `proxy.ts` can also serve it at `https://mcp.startfund.ironvale.llc/v1`, but that domain is not live yet ([#202](https://github.com/Sarthib7/startfund/issues/202)). The app serves that path as a gateway and forwards each request to the Railway container. OAuth protects it, and the discovery files name the same public endpoint (`app/.well-known/_lib/discovery.ts:8`). See [OAuth status](#oauth-status) and [The public gateway](#the-public-gateway).

## Tools

The server advertises fourteen public tools (`scripts/mcp-protocol.mjs`, `publicSpecs`; the line citations in this guide predate the two billing tools added on 2026-12-26). The first seven are read tools; `draft_outreach`, `share_report`, `suggest_opportunity`, `submit_feedback`, and `update_delivery_preferences` are write tools added after the `bef4245` revision of this guide. `get_billing_status` is a read tool; `create_checkout` is a write tool that creates a Stripe-hosted checkout session and charges nothing itself (see [Billing tools](#billing-tools)).

| Tool | Use it for | Upstream call |
| --- | --- | --- |
| `search_funding` | Search the funding catalog, evidence, and news or filing signals. Filters: `q`, `source`, `limit`. | `GET /api/catalog` (`scripts/mcp-protocol.mjs:130-131`) |
| `analyze_company` | Infer a draft profile from a public company website. | `POST /api/assistant` with `action: "analyze_company"` (`scripts/mcp-protocol.mjs:130`, `scripts/mcp-protocol.mjs:139`) |
| `recommend` | Rank funding opportunities, work out how much the company could apply for (`potential`) and return a project funding check. | `POST /api/assistant` with `action: "recommend"` |
| `builder_bundle` | Find official free tiers and startup credits. | `POST /api/assistant` with `action: "builder_bundle"` |
| `funding_report` | Return the cited funding report for a confirmed profile. The default returns `report` data and the same content as `markdown`; pass `format: "json"` or `format: "markdown"` to get one of them. | `POST /api/report` (`scripts/mcp-protocol.mjs:130`, `scripts/mcp-protocol.mjs:139`) |
| `get_account_state` | Read the signed-in account plan, subscription status, analysis balance, limits, and how many products are saved. | `GET /api/account/state` |
| `get_funding_updates` | Read the funding update journal, cursor paged (Free 10/day, Pro 500/day). | `GET /api/agent/updates` (`scripts/mcp-protocol.mjs:130`, `scripts/mcp-protocol.mjs:132`) |
| `draft_outreach` | Draft outreach for one listing id: from a `recommend` scan, or on paid plans also from `search_funding` (`lib/draft-match.ts`). Meters the draft quota and uses scan quota if it must run a new scan. | `POST /api/assistant` with `action: "draft_outreach"` |
| `share_report` | Publish a read-only report snapshot and return its `/s/` path and full `url`. If a response times out or is lost, retry with the same profile and credentials (or the same anonymous visitor cookie) within five minutes. A saved share returns the same link without using another scan. For recovery without a visitor cookie, recovery outside the short window, or a distinct snapshot, pass a new UUID v4 `requestId` on creation and reuse it on retry. | `POST /api/assistant` with `action: "share_report"` |
| `suggest_opportunity` | Submit an opportunity for operator review; pending means not yet listed. | `POST /api/suggestions` (`scripts/mcp-protocol.mjs:45-48`) |
| `submit_feedback` | Submit user-consented product feedback, a listing dispute (`relatedUrl`), or a bug ticket (`severity`); relay the returned `ticketId` to the user. Free 5/day, Pro 20/day, burst 3/min. | `POST /api/feedback` |
| `update_delivery_preferences` | Set newsletter and alert preferences for a Premium OAuth account. | `POST /api/digest` with `action: "preferences"` (`scripts/mcp-protocol.mjs:45-48`) |
| `create_checkout` | Return a StartFund hosted confirmation URL for the signed-in account, for plan `Pro` (default) or `Premium`. The buyer must open the page and tick the EU withdrawal acknowledgement personally before Stripe Checkout opens. Agent-passed consent is not accepted. Requires the account's OAuth access token; operator API keys are not account identities. Metered as a checkout attempt, burst 3/min. | `POST /api/account/checkout` (`app/api/account/checkout/route.ts`, `lib/billing.ts`) |
| `get_billing_status` | Read the account's billing detail: plan, subscription status and tier, customer and Pro-key flags, prices, and whether payments are enabled. Read-only, no secrets and no Stripe IDs. Same account-identity requirement as `create_checkout`. | `GET /api/account/billing` (`app/api/account/billing/route.ts`, `lib/account-state.ts` `billingStatus`) |

Responses to MCP callers are kept small, because an agent pays for every token. `search_funding` and `recommend` cut a listing description to about 400 characters and end it with `…`; the full text is at the listing's `url` (`lib/mcp-response.ts`). `potential.notCounted` lists the first five amounts that were left out; its `count` is the full number. The REST API returns the full text.

For the question "what funding fits this project", call `recommend` with a confirmed profile. It ranks opportunities and returns a project funding check (`scripts/mcp-protocol.mjs:15`). If you need the cited report with published amounts, per-currency ranges, totals, and sources, call `funding_report` next (`scripts/mcp-protocol.mjs:10`). If you only have a company URL, call `analyze_company` first. `get_funding_updates` is metered by plan (Free: 10/day, Pro: 500/day); the shared-key adapter path needs a Pro agency key (`scripts/mcp-protocol.mjs:4`). To act on a match, call `draft_outreach` with the same profile and the listing id, or publish a snapshot with `share_report`. `update_delivery_preferences` writes only for a Premium account reached through an OAuth access token; API keys and billing keys have no account identity and receive a 403 (`app/api/digest/route.ts:43-49`).

The tool schemas are the `inputSchema` values returned by `tools/list` (`scripts/mcp-protocol.mjs:62-73`). A successful tool call puts the upstream JSON in `result.content[0].text` as a string (`scripts/mcp-protocol.mjs:146`). A failed tool call returns HTTP 200 with `result.isError: true` and the error text in `result.content[0].text` (`scripts/mcp-protocol.mjs:147`).

### Billing tools

SHIPPED 2026-12-27 (PRs #193/#194, #196), documented 2026-12-26 against this contract. `create_checkout` and `get_billing_status` both require a verified account identity: the account's own OAuth access token. Operator API keys (service or agency keys) and visitor cookies are not account identities and are rejected. The error shapes echo `lib/account-state.ts`.

| Check | Rule |
| --- | --- |
| Anonymous caller | `401`. Sign in through the OAuth flow above and retry with the account's access token. |
| Non-account credential (service key, agency key, visitor) | `403`. Operator API keys are not account identities. |
| Payments not yet enabled | `create_checkout` answers `503` with a do-not-retry message. This is non-retryable: retrying cannot succeed until the operator side changes. |
| Stripe cannot be reached | `create_checkout` answers `503` and says to try again in a few minutes. Nothing was charged. |
| Account already paid, or an open session belongs to another account | `create_checkout` answers `409`. |
| Rate limit | `create_checkout` is metered as a checkout attempt with a burst of 3 per minute (`lib/usage.ts`, action `checkout`). |

`create_checkout` input schema: `{type: "object", properties: {plan: {type: "string", enum: ["Pro", "Premium"]}}, additionalProperties: false}`. No field is required; `plan` defaults to `Pro`. There is no `euWithdrawalConsent` argument: consent must be given by the buyer on the hosted page. A successful call returns `{url}` pointing at `/checkout/confirm` on StartFund. Opening that page, ticking the acknowledgement, and pressing Subscribe and pay creates the Stripe-hosted Checkout session. The tool call itself charges nothing and creates no subscription.

`get_billing_status` input schema: `{type: "object", properties: {}, additionalProperties: false}`. It is read-only and makes no Stripe API calls. It returns `{plan, subscription: {status, tier} | null, customer, issued, prices: {Pro: 9, Premium: 19}, premiumEnabled, enabled}`: the plan, the subscription status and tier or `null`, whether a customer record exists, whether a Pro API key was issued, the plan prices in USD, whether Premium purchase is open, and whether payments are enabled at all. The response contains no secrets and no Stripe customer or account IDs.

The two tools overlap `get_account_state`'s billing block by design. `get_account_state` stays the account overview (plan, analysis balance, limits); `get_billing_status` is the billing detail.

Stripe context: live keys are configured, and checkout session creation is blocked account-side until Stripe identity verification passes (`charges_enabled: false`). Until then `create_checkout` returns the `503` above. No code change is needed when verification clears.

The server has seventeen tools in total: the fourteen public ones above, and three that only an operator can use. The remote HTTP server returns only the tools the authenticated caller may use. Public remote callers receive fourteen tools. Admin remote callers receive all seventeen. The local stdio bridge lists all seventeen because it is a single-user local process; the upstream admin routes still enforce the operator credential.

| Operator-only tool | What it does | Upstream call |
| --- | --- | --- |
| `admin_create_invites` | Mint 1 to 10 one-time invite codes | `POST /api/admin/invites` |
| `admin_list_applications` | Read the waitlist with each entry's applied flag | `GET /api/admin/waitlist` |
| `admin_whitelist_candidate` | Invite one candidate and email the code when mail is configured | `POST /api/admin/whitelist` |

They require the admin bearer from `MCP_ADMIN_TOKEN`, which the remote server forwards upstream (`scripts/mcp-protocol.mjs:84-89`). A normal remote user token cannot see or invoke them at the remote MCP boundary. The local stdio bridge lists them, but the upstream admin route rejects a non-admin key. Setup and call examples are in [docs/admin-via-mcp.md](admin-via-mcp.md).

`HANDOFF.md:17` still says five tools. That predates `funding_report`, `get_account_state`, the write tools, and the operator tools. `README.md` is current.

## Connect over stdio

The stdio bridge is a local Node process. It reads one JSON-RPC message per line from stdin and writes one reply per line (`scripts/mcp.mjs:12-30`). Before parsing, it requires valid UTF-8 and rejects object or array nesting at depth 128, the same boundary used by the HTTP transport (`scripts/mcp-protocol.mjs:80-103`). It needs Node.js 24 or later (`package.json:6-8`) and an installed checkout (`npm ci`, then `npm test`, `npm run build`, `npm start` in `README.md:5-10`).

Two environment variables control it:

| Variable | Required | Meaning |
| --- | --- | --- |
| `STARTFUND_URL` | No | Upstream Startfund origin. Default is `http://127.0.0.1:3100` (`scripts/mcp.mjs:5`). |
| `STARTFUND_API_KEY` | No in code, yes for the private beta | Bearer key sent to the upstream Startfund API (`scripts/mcp.mjs:6`, `scripts/mcp-protocol.mjs:42-43`). |

Exact host config:

```json
{
  "mcpServers": {
    "startfund": {
      "command": "node",
      "args": ["/absolute/path/to/startfund/scripts/mcp.mjs"],
      "env": {
        "STARTFUND_URL": "http://127.0.0.1:3100",
        "STARTFUND_API_KEY": "<operator-provisioned key>"
      }
    }
  }
}
```

If your MCP host does not accept a per-server `env` block, set both variables in the host's own environment. The `args` path must be absolute. `npm run mcp` starts the same bridge from a terminal (`package.json:13`).

The stdio bridge has no MCP-layer auth. It is a local process, and the API key is an upstream credential. It lists the operator tools, but the upstream admin routes decide whether that key may use them. Use a key from `RADAR_API_KEYS` (`README.md:38`) and send it only as `STARTFUND_API_KEY` (`README.md:60`). On the private beta deployment all tool calls require a valid key (`README.md:118`). Never use a Stripe-backed Pro key for an evaluator: it can restore access to the subscription's Customer Portal (`README.md:118`).

## Connect over HTTP

The remote adapter is a separate HTTP server. It accepts one JSON-RPC message or a batch array on `POST /mcp` and answers with JSON (`mcp-server/server.mjs:51-73`). `STARTFUND_URL` is required, or the process exits (`mcp-server/server.mjs`). `STARTFUND_API_KEY` is optional and stays server-side: it is the upstream credential in shared-secret and open modes, and OAuth mode forwards the caller's token instead. The port comes from `PORT`, then `MCP_PORT`, then `8080` (`mcp-server/server.mjs:7`).

Exact host config:

```json
{
  "mcpServers": {
    "startfund": {
      "type": "http",
      "url": "https://startfund.ironvale.llc/mcp"
    }
  }
}
```

The endpoint is published here and in the agent discovery files (`app/.well-known/_lib/discovery.ts:8`). Health stays on the Railway host: `https://mcp-production-e2dfd411.up.railway.app/health`.

Usage limits for a signed-in MCP caller are counted per account: the daily plan limit, the burst limit per minute and the overall daily cap apply, and callers do not share a limit because their requests pass through the same server (`accountNetwork` in `lib/usage.ts`). Anonymous and API key calls are still also counted per network address.

Clients never send the Startfund operator key. In OAuth mode the adapter forwards the caller's own bearer token upstream, and the app identifies the user from it, so no shared key is needed (`mcp-server/server.mjs:18-22`, `lib/usage.ts:61-70`). In shared-secret and open modes the adapter attaches its own `STARTFUND_API_KEY` to upstream requests (`scripts/mcp-protocol.mjs:42-43`, `mcp-server/README.md`). The only credential an HTTP client sends to the adapter is the MCP-layer credential described in [Authentication](#authentication).

Protocol notes for client authors:

- Methods: `initialize`, `ping`, `tools/list`, `tools/call`. Other methods return JSON-RPC `-32601` (`scripts/mcp-protocol.mjs:28-58`).
- Version: the server prefers `2025-11-25`. It echoes a requested version only if that version is in its supported set, otherwise it answers with `2025-11-25` (`scripts/mcp-protocol.mjs:20-21`, `scripts/mcp-protocol.mjs:30`).
- `POST /mcp` requires `content-type: application/json` or it returns `415` (`mcp-server/server.mjs:56-57`).
- Notifications, meaning messages without `id`, return `202` with an empty body (`mcp-server/server.mjs:71-73`).
- The server returns `application/json`, never `text/event-stream` (`mcp-server/server.mjs:23-26`, `mcp-server/README.md:240-242`).
- A foreign `Origin` header returns `403`. Requests without `Origin` pass. Browser origins pass only when they match `MCP_RESOURCE_URL`, `MCP_ALLOWED_ORIGINS`, or a local host origin. Matching the request `Host` is not enough.
- A `401` challenge includes `resource_metadata` and `scope="mcp:tools"`, so clients know which scope to request.
- When exchanging the authorization code for a token, send the RFC 8707 `resource` parameter set to the MCP resource (e.g. `resource=https://startfund.ironvale.llc/mcp`). With it you receive the ES256 JWT the MCP accepts; without it the token endpoint returns an opaque token that `/mcp` rejects with 401. Clients like Claude and Cursor send `resource` automatically.

Start it locally with:

```sh
STARTFUND_URL=http://127.0.0.1:3100 node mcp-server/server.mjs
```

## Authentication

There are two credential layers. Do not confuse them.

| Layer | Applies to | Credential | Checked by |
| --- | --- | --- | --- |
| MCP gate | Remote HTTP adapter only | OAuth bearer JWT, shared secret, or nothing | `mcp-server/auth.mjs` |
| Upstream API | Both transports | In OAuth mode, the caller's own MCP bearer token, forwarded by the adapter. In shared-secret and open modes, the operator key in `STARTFUND_API_KEY` | The Startfund app: `usageIdentity` in `lib/usage.ts` verifies the JWT or the API key (`lib/usage.ts:52-72`, `lib/mcp-token.ts:160-194`) |

The stdio bridge has only the upstream layer, and it always uses the operator key. The HTTP adapter has both layers when its MCP gate is enabled. In OAuth mode the adapter forwards the caller's token, so the app identifies the user from its `sub` and no shared key is needed. In shared-secret and open modes the operator key lives in the adapter environment. Clients never send the operator key to the remote adapter.

### MCP gate modes and precedence

The gate builds one mode from environment variables at startup. The precedence is OAuth token, then admin token, then shared secret, then open (`mcp-server/auth.mjs:62`):

| Order | Condition | Mode | Credential | Empty `authorization_servers`? |
| --- | --- | --- | --- | --- |
| 1 | `OAUTH_ISSUER` is set | `oauth` | `Authorization: Bearer <jwt>`, or the admin bearer | No |
| 2 | `OAUTH_ISSUER` unset and `MCP_ADMIN_TOKEN` set | `admin` | `Authorization: Bearer <admin token>` | Yes |
| 3 | Both unset and `MCP_SHARED_SECRET` set | `shared-secret` | `x-mcp-token: <secret>` | Yes |
| 4 | All three unset | `open` | None | Yes |

A JWT is checked first. The admin bearer is accepted only after a failed JWT check (`mcp-server/auth.mjs:176`, `mcp-server/auth.mjs:195-199`). The shared secret is read only when both `OAUTH_ISSUER` and `MCP_ADMIN_TOKEN` are unset (`mcp-server/auth.mjs:62`), so it is not a fallback after a failed check of either.

In `admin` mode the token is compared in constant time (`mcp-server/auth.mjs:26-31`) and forwarded upstream. Set it to the same value as `RADAR_ADMIN_TOKEN`, which the admin routes verify (`lib/admin.ts:3-7`). An admin bearer over MCP can mint invites, read applications, and email a candidate, so keep it out of shared clients. See [docs/admin-via-mcp.md](admin-via-mcp.md).

`GET /health` is public in every mode. It reports the mode as `auth`, whether an admin bearer is configured as `adminAuth` (`mcp-server/auth.mjs:216`), and the upstream credential as `upstreamAuth` (`"user-token"` in `oauth` and `admin` modes, `"service-key"` in shared-secret and open modes), and never returns the key, the shared secret, or a token (`mcp-server/server.mjs:44-46`, `mcp-server/README.md`). Check it first when debugging:

```sh
curl -s https://mcp-production-e2dfd411.up.railway.app/health
```

### OAuth mode

Set `OAUTH_ISSUER` to the authorization server issuer. The gate checks a bearer JWT with these rules (`mcp-server/auth.mjs:133-162`):

| Check | Rule |
| --- | --- |
| Algorithm | `RS256` or `ES256` only. `alg: none` and every other algorithm are rejected (`mcp-server/auth.mjs:12`, `mcp-server/auth.mjs:138`). |
| Signature | Verified against the issuer's JWKS public key (`mcp-server/auth.mjs:141-151`). |
| Issuer | `iss` must equal `OAUTH_ISSUER` exactly (`mcp-server/auth.mjs:152`). |
| Expiry | `exp` is required. A token older than its `exp` plus 60 seconds of clock skew is rejected (`mcp-server/auth.mjs:9-10`, `mcp-server/auth.mjs:154-155`). |
| Not before | If `nbf` is present, it must be a finite number and within the skew window (`mcp-server/auth.mjs:156-159`). |
| Audience | `aud` must contain the expected audience (`mcp-server/auth.mjs:160-161`). |

The expected audience is `OAUTH_AUDIENCE` when set. Otherwise it is `MCP_RESOURCE_URL`, or the request origin plus `/mcp` when neither is set (`mcp-server/auth.mjs:56`, `mcp-server/auth.mjs:62-66`, `mcp-server/auth.mjs:181`).

After the gate accepts a token, `POST /mcp` forwards that same bearer token to the upstream API (`mcp-server/server.mjs:18-22`, `mcp-server/server.mjs:55`). The raw token is attached to the gate result as a symbol field, so it is not part of the authorization body or metadata (`mcp-server/auth.mjs:6`, `mcp-server/auth.mjs:164-167`). The app verifies the token again in `usageIdentity` against the same issuer, the MCP resource audience, expiry, and the `mcp:tools` scope when present (`lib/mcp-token.ts:160-194`, `lib/usage.ts:61-70`), then identifies the caller as `account:<sub>` with the plan from the billing lookup. No shared operator key is involved in this mode.

Key handling:

- The gate reads `${OAUTH_ISSUER}/.well-known/openid-configuration` once and requires a `jwks_uri` string (`mcp-server/auth.mjs:8`, `mcp-server/auth.mjs:78-93`).
- Keys are cached by `kid` for 10 minutes and refetched once when a token names an unknown `kid` (`mcp-server/auth.mjs:9`, `mcp-server/auth.mjs:103-105`, `mcp-server/auth.mjs:126-131`).
- A token without a `kid` is rejected when the issuer publishes more than one signing key (`mcp-server/auth.mjs:116-123`).
- Tokens and the shared secret are never logged (`mcp-server/README.md:60`, `tests/mcp-auth.test.ts:124-164`).

Server variables for OAuth mode:

| Variable | Required | Meaning |
| --- | --- | --- |
| `OAUTH_ISSUER` | Yes, for OAuth mode | Issuer URL. Trailing slashes are stripped (`mcp-server/auth.mjs:53-54`). |
| `MCP_RESOURCE_URL` | Recommended | Exact public MCP endpoint. Becomes `resource` in the metadata and the expected audience when `OAUTH_AUDIENCE` is unset (`mcp-server/auth.mjs:62-66`). |
| `OAUTH_AUDIENCE` | Optional | Overrides the expected audience (`mcp-server/auth.mjs:56`). |
| `OAUTH_SCOPES` | Optional | Space or comma separated scopes advertised in metadata. Default `mcp:tools` (`mcp-server/auth.mjs:11`, `mcp-server/auth.mjs:58`, `mcp-server/auth.mjs:198`). |
| `MCP_ALLOWED_ORIGINS` | Optional | Extra space or comma separated browser origins accepted by the MCP edge. `MCP_RESOURCE_URL` is always accepted. |
| `MCP_GATEWAY_SECRET` | Optional | Shared trust secret for the public app gateway. When set on an upstream, `POST /mcp` also needs the exact `x-startfund-gateway` value. Set the same value in the Vercel app environment. |

Set `MCP_RESOURCE_URL` on a deployed server. Without it the resource URL comes from `x-forwarded-proto` and `x-forwarded-host` or `host`, and the default forwarded protocol is `http` (`mcp-server/auth.mjs:20-23`). A wrong scheme changes both `resource` and the expected audience.

### The OAuth authorization server in this app

The app owns the accounts. It is also the OAuth authorization server for MCP clients. It uses Better Auth with the JWT, MCP, and CIMD plugins (`lib/accounts.ts:163-165`, dependencies at `package.json:22-23`).

The issuer is the Better Auth base URL. The base URL comes from `BETTER_AUTH_URL`, then `RADAR_PUBLIC_ORIGIN`, then a Vercel host, then `http://localhost:3100` (`lib/accounts.ts:55-58`, `lib/accounts.ts:126`). Better Auth mounts under `/api/auth`, so the issuer is `<base origin>/api/auth`. VERIFIED locally: with `BETTER_AUTH_URL=http://localhost:3100`, the context base URL and discovery issuer are both `http://localhost:3100/api/auth`, discovery is served at `/api/auth/.well-known/openid-configuration` with status 200, and the document lists the four scopes below.

What the provider offers, per the committed tests:

| Property | Value | Evidence |
| --- | --- | --- |
| Issuer | `<base origin>/api/auth` | `tests/oauth-as.test.ts:23-33` |
| Authorize and token endpoints | `<issuer>/oauth2/authorize`, `<issuer>/oauth2/token` | `tests/oauth-as.test.ts:28-29` |
| JWKS | `<issuer>/jwks`, with an `ES256` key that has a `kid` | `tests/oauth-as.test.ts:30`, `tests/oauth-as.test.ts:46-56` |
| Scopes | `openid profile offline_access mcp:tools` | `lib/mcp-oauth-options.ts:11` |
| PKCE | `S256` supported | `tests/oauth-as.test.ts:32` |
| Client registration | Client ID Metadata Documents supported by default. Dynamic client registration is opt-in through `MCP_ALLOW_DCR=1` | `lib/mcp-oauth-options.ts:21-38`, `tests/mcp-dcr.test.ts:68-118`, `tests/oauth-as.test.ts:31` |
| Token signing | `ES256` is pinned for the signing key | `lib/accounts.ts:161-163` |
| Consent | `/consent` re-verifies the signed query before it grants anything | `lib/mcp-oauth-options.ts:24`, `app/consent/page.tsx:46-53`, `app/consent/actions.ts:9-19` |
| Sign-in | Magic link at `/login`. Invite-only by default. A new email with no valid invite is recorded as a waitlist signup and a beta application before the route answers `{ok:true}` | `lib/accounts.ts:204-214`, `lib/waitlist.ts:5-12`, `app/login/page.tsx:17`, `README.md:23`, `README.md:27`, `tests/login-feedback.test.ts:74-97` |

The app also serves its own protected-resource metadata and RFC 8414 metadata. `proxy.ts:7-9` limits auth-handler delegation to `/.well-known/oauth-authorization-server*`, `/.well-known/openid-configuration`, and `/.well-known/oauth-protected-resource*`; every other `/.well-known/*` request falls through to its own public Next route (`proxy.ts:34-40`). VERIFIED locally: `GET /.well-known/oauth-protected-resource` returns the configured resource and the issuer, and the RFC 8414 document is served at `/.well-known/oauth-authorization-server/api/auth`.

An MCP client does not need to hardcode those URLs. It reads them from discovery, as described next.

### Client OAuth flow

1. Call `POST /mcp` without a credential. The adapter answers `401` with a `WWW-Authenticate` header (`mcp-server/server.mjs:27`).
2. Read `resource_metadata` from that header and fetch it. The document names the resource and one or more authorization servers (`mcp-server/auth.mjs:194-199`).
3. Fetch OIDC discovery at `<authorization_server>/.well-known/openid-configuration`. This is the URL the resource server itself uses (`mcp-server/auth.mjs:8`, `mcp-server/auth.mjs:83`).
4. Register the client. Client ID Metadata Documents are supported. Dynamic client registration is off by default; `MCP_ALLOW_DCR=1` advertises `registration_endpoint`, and unauthenticated registration also needs `MCP_ALLOW_UNAUTHENTICATED_DCR=1` (`lib/mcp-oauth-options.ts:28-37`, `tests/mcp-dcr.test.ts:119-159`). The deployed flag settings are UNVERIFIED. A client that needs dynamic client registration connects only when the deployment enables it. VERIFIED in the installed provider source: the OAuth provider includes a default `/oauth2/register` rate-limit rule of 5 requests per 60 seconds unless `rateLimit.register` is false (`node_modules/@better-auth/oauth-provider/dist/authorize-BNRNu0Vn.mjs`). Do not treat that rule as a complete mass-registration defense. Its deployed effectiveness depends on client-IP resolution and the runtime's rate-limit storage.
5. Authorize with `response_type=code` and PKCE `S256`. The user signs in and accepts on `/consent`.
6. Exchange the code at the token endpoint. The provider signs `ES256` access tokens and binds them to the configured MCP resource (`lib/accounts.ts:161-163`, `tests/oauth-as.test.ts:67-73`). The resource server verifies such a token (`tests/oauth-as.test.ts:100-111`).
7. Retry `POST /mcp` with `Authorization: Bearer <jwt>`.

Keep these three strings in exact agreement, or the gate rejects the token (`mcp-server/auth.mjs:152`, `mcp-server/auth.mjs:181`, `mcp-server/README.md:120-134`):

- The app's `MCP_RESOURCE_URL` (the token audience source).
- The MCP server's `MCP_RESOURCE_URL` (the expected audience when `OAUTH_AUDIENCE` is unset).
- The issuer advertised in `authorization_servers`, equal to the MCP server's `OAUTH_ISSUER`.

The app has a hardcoded fallback MCP resource URL in `lib/mcp-oauth-options.ts:8`, exposed by `lib/accounts.ts:23`. Do not rely on it. Set `MCP_RESOURCE_URL` explicitly on both deployments.

### Shared-secret mode

Set `MCP_SHARED_SECRET` to a long random value, for example `openssl rand -hex 32` (`mcp-server/README.md:72-73`). Clients send it in the `x-mcp-token` header. The comparison hashes both sides and uses a timing-safe compare (`mcp-server/auth.mjs:26-31`, `mcp-server/auth.mjs:173-177`).

A missing or wrong token returns `401` with a `WWW-Authenticate` challenge that has no `error` attribute. VERIFIED locally:

```text
HTTP/1.1 401 Unauthorized
www-authenticate: Bearer resource_metadata="http://127.0.0.1:8080/.well-known/oauth-protected-resource"
```

The metadata document advertises no authorization server in this mode, because `authorization_servers` is empty when `OAUTH_ISSUER` is unset (`mcp-server/auth.mjs:194-199`). The secret does not rotate itself. Change the variable and restart to rotate it. Upstream requests keep using the adapter's `STARTFUND_API_KEY`; the shared secret is not forwarded (`mcp-server/server.mjs:18-22`).

This mode needs a client that can add `x-mcp-token` to every request. Many clients only support a bearer token or an interactive OAuth flow. Use shared-secret mode as an interim step, not the long-term client path.

### Open mode

With neither `OAUTH_ISSUER` nor `MCP_SHARED_SECRET`, `POST /mcp` is public (`mcp-server/auth.mjs:54`, `mcp-server/auth.mjs:169-172`). Use open mode only for a local check. A deployed open adapter lets anyone spend the server's `STARTFUND_API_KEY` quota.

### The public gateway

`app/mcp/route.ts` is the public entrypoint. It forwards `POST` and `GET` to `MCP_UPSTREAM_URL`, which defaults to `https://mcp-production-e2dfd411.up.railway.app/mcp`. It forwards `authorization`, `content-type`, `accept`, `origin`, `mcp-protocol-version`, and `mcp-session-id` unchanged, and it returns the upstream status, body, and headers unchanged. The response carries `x-startfund-via: gateway`.

The gateway sets `x-forwarded-host` and `x-forwarded-proto` from the public request URL. It ignores client-supplied values for those two headers. The upstream builds its RFC 9728 `resource_metadata` URL from `MCP_RESOURCE_URL` when that variable is set, and otherwise from the request origin (`mcp-server/auth.mjs:69-75`). The Railway edge overwrites `x-forwarded-host` with the Railway host before the container sees it. As recorded on 2026-12-02, a production build of this app returned `www-authenticate: Bearer resource_metadata="https://mcp-production-e2dfd411.up.railway.app/.well-known/oauth-protected-resource"` for a tokenless `POST /mcp`. The current deployment is UNVERIFIED. If the container sets `MCP_RESOURCE_URL`, the challenge names the public metadata URL instead. The gateway returns that header unchanged, as designed. A client follows the URL and reads `resource` from the metadata document.

The audience has a separate setting. The app binds tokens to `MCP_RESOURCE_URL`, or to the app default `https://startfund.ironvale.llc/mcp` (`lib/mcp-oauth-options.ts:8`, `lib/accounts.ts:23`). The container expects `OAUTH_AUDIENCE`, then its own `MCP_RESOURCE_URL`, then the request origin plus `/mcp` (`mcp-server/auth.mjs:56`, `mcp-server/auth.mjs:62-66`, `mcp-server/auth.mjs:181`). As recorded on 2026-12-02, the deployed container reported its resource as `https://mcp-production-e2dfd411.up.railway.app/mcp`. The current deployment value is UNVERIFIED. Set `MCP_RESOURCE_URL=https://startfund.ironvale.llc/mcp` on the container so the metadata and the expected audience name the public endpoint. INFERRED from the code: until that deployment value changes, a token bound to the public endpoint fails the container's audience check. A deployment setting is outside this checkout.

The gateway has a 60 second function limit (`maxDuration = 60`). A `funding_report` call scans live sources and can run past 30 seconds, so this ceiling is a known limit of the gateway path. The upstream's own 30 second fetch timeout still applies (`scripts/mcp-protocol.mjs:47`).

If the upstream is unreachable, the gateway answers `503` with `Retry-After: 5` and a JSON-RPC error body. It never returns a stack trace.

VERIFIED in this checkout: the gateway forwards a `POST` body, the `authorization` header, and the `origin` header. It overrides a client-supplied `x-forwarded-host` with the public host, keeps cookies at the gateway, passes a `401` and its `WWW-Authenticate` header through unchanged, and answers `503` with `Retry-After` when the upstream fetch throws (`tests/public-entry.test.ts`).

### RFC 9728 metadata endpoint

`GET /.well-known/oauth-protected-resource` returns the protected-resource metadata. The path is fixed in `mcp-server/auth.mjs:3` and the route is served in every mode (`mcp-server/server.mjs:47-50`). `GET` and `HEAD` are allowed. Other methods return `405` (`mcp-server/server.mjs:48`).

```json
{
  "resource": "https://startfund.ironvale.llc/mcp",
  "authorization_servers": ["https://<app-origin>/api/auth"],
  "bearer_methods_supported": ["header"],
  "scopes_supported": ["mcp:tools"]
}
```

- `resource` is `MCP_RESOURCE_URL` when set. Otherwise it is the request origin plus `/mcp` (`mcp-server/auth.mjs:62-66`). As recorded on 2026-12-02, the deployed container reported the Railway endpoint; the current deployment value is UNVERIFIED. Set `MCP_RESOURCE_URL=https://startfund.ironvale.llc/mcp` on the container so the document names the public endpoint.
- `authorization_servers` is the issuer in OAuth mode, and `[]` in the other modes (`mcp-server/auth.mjs:194-199`).
- `bearer_methods_supported` is always `["header"]` (`mcp-server/auth.mjs:197`).
- `scopes_supported` comes from `OAUTH_SCOPES` and defaults to `mcp:tools` (`mcp-server/auth.mjs:11`, `mcp-server/auth.mjs:58`).
- The document is public and never needs a credential (`mcp-server/server.mjs:47-50`).

This endpoint is not RFC 8414 authorization-server metadata. The authorization-server metadata is served by the app at the issuer path, as shown in [The OAuth authorization server in this app](#the-oauth-authorization-server-in-this-app).

### 401 challenge shape

The adapter sends a `WWW-Authenticate` header on every request rejected by the auth gate, plus a JSON-RPC error body (`mcp-server/server.mjs:27`). The header starts with `Bearer` and a `resource_metadata` parameter when the request origin is resolvable (`mcp-server/auth.mjs:186-192`).

Missing credential:

```text
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer resource_metadata="https://mcp-production-e2dfd411.up.railway.app/.well-known/oauth-protected-resource"
```

```json
{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Unauthorized"}}
```

Rejected bearer token:

```text
HTTP/1.1 401 Unauthorized
content-type: application/json
www-authenticate: Bearer resource_metadata="https://mcp-production-e2dfd411.up.railway.app/.well-known/oauth-protected-resource", error="invalid_token", error_description="Token expired"
```

```json
{"jsonrpc":"2.0","id":null,"error":{"code":-32001,"message":"Invalid token"}}
```

Both examples follow the code at `mcp-server/server.mjs:27` and `mcp-server/auth.mjs:169-170`. The `error_description` is a short safe string, not the raw exception text (`mcp-server/auth.mjs:32-35`). The URLs in the examples are the values recorded on 2026-12-02 from the deployed server, which the public gateway forwards unchanged. The current deployment is UNVERIFIED. VERIFIED locally: a malformed bearer produced `error="invalid_token", error_description="Malformed token"`; a missing credential produced the header with no `error` parameter.

### OAuth status

VERIFIED in this checkout:

- The authorization-server discovery document and JWKS are served (`tests/oauth-as.test.ts:23-56`).
- The protected-resource metadata names the configured resource and issuer (`tests/oauth-as.test.ts:58-73`).
- The 401 challenge carries the RFC 9728 metadata URL (`tests/oauth-as.test.ts:75-98`).
- An `ES256` token signed by this authorization server passes the real MCP gate (`tests/oauth-as.test.ts:100-111`).
- These tests pass together with the protocol and auth tests: 25 tests, 25 pass, 0 fail (VERIFIED: `npx tsx --import ./scripts/test-env.mjs --test tests/mcp-protocol.test.ts tests/mcp-auth.test.ts tests/oauth-as.test.ts`).

UNVERIFIED:

- The full browser flow: authorize, sign in, consent, code exchange, then an access token accepted by a deployed MCP server. No test in this checkout covers the code exchange end to end.
- Any production deployment of `origin/main` at `52cedae`. `HANDOFF.md` does not track the live commit, so production state must be confirmed with the deployment.

The endpoint is published. The full browser flow stays UNVERIFIED as listed above, so report an OAuth failure instead of working around it.

## Local development

Start the app and the HTTP adapter in two terminals. The app listens on port 3100 (`package.json:10`). The adapter listens on 8080 unless `PORT` or `MCP_PORT` overrides it (`mcp-server/server.mjs:7`).

```sh
# terminal 1
npm ci
npm run dev

# terminal 2
STARTFUND_URL=http://127.0.0.1:3100 node mcp-server/server.mjs
```

Checks, all VERIFIED against the local adapter on 2026-12-02, before the billing tools landed; the current `/health` tools list also contains `create_checkout` and `get_billing_status` after `update_delivery_preferences`:

```sh
curl -s http://127.0.0.1:8080/health
# {"ok":true,"tools":["search_funding","analyze_company","recommend","builder_bundle","funding_report","get_account_state","get_funding_updates","draft_outreach","share_report","suggest_opportunity","submit_feedback","update_delivery_preferences","admin_create_invites","admin_list_applications","admin_whitelist_candidate"],"upstream":"http://127.0.0.1:3100","hasKey":false,"auth":"open","adminAuth":false,"upstreamAuth":"service-key"}

curl -s http://127.0.0.1:8080/.well-known/oauth-protected-resource
# {"resource":"http://127.0.0.1:8080/mcp","authorization_servers":[],"bearer_methods_supported":["header"],"scopes_supported":["mcp:tools"]}

curl -s -X POST http://127.0.0.1:8080/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
# {"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-11-25","capabilities":{"tools":{}},"serverInfo":{"name":"startfund","version":"0.1.0"}}}
```

Tool calls need an upstream key on the private beta (`README.md:118`). Put a key of at least 24 characters in the app's `RADAR_API_KEYS` (`README.md:38`), then restart the adapter with the same value in `STARTFUND_API_KEY`. Without a key the app answers `401` and the tool result is `isError: true`.

To test the shared-secret gate locally:

```sh
MCP_SHARED_SECRET=dev-secret STARTFUND_URL=http://127.0.0.1:3100 node mcp-server/server.mjs
```

A request with no `x-mcp-token` returns the `401` shown in [401 challenge shape](#401-challenge-shape). A request with `-H 'x-mcp-token: dev-secret'` returns the normal JSON-RPC reply.

## Troubleshooting

| Symptom | Source | Likely cause | Fix |
| --- | --- | --- | --- |
| `401` with `error="invalid_token"` and an `error_description` | `mcp-server/auth.mjs:169-170`, `mcp-server/auth.mjs:186-192` | Bearer token rejected: expired, wrong issuer, wrong audience, bad signature, unsupported algorithm, or unknown key | Get a fresh token for this resource. Check that the issuer, both resource URLs, and the audience match exactly. Do not disable the gate to test. |
| `401 Unauthorized` with no `error` attribute | `mcp-server/auth.mjs:169`, `mcp-server/auth.mjs:164-170` | No credential was sent, or `x-mcp-token` is missing or wrong in shared-secret mode | Check `/health` for `auth`. Send `Authorization: Bearer` in OAuth mode, or the exact `x-mcp-token` in shared-secret mode. |
| Tool result has `isError: true` and text such as `Bearer API key required.` | `scripts/mcp-protocol.mjs:51-56`, `app/api/agent/updates/route.ts:12` | The adapter's `STARTFUND_API_KEY` is missing, invalid, or the plan quota for `get_funding_updates` | Set a valid `RADAR_API_KEYS` key as `STARTFUND_API_KEY` on the adapter host and restart it. Check `/health` for `hasKey`. |
| Tool result has `isError: true` and text such as `Authentication required.` | `proxy.ts:44-48`, `scripts/mcp-protocol.mjs:51-56` | Upstream `STARTFUND_URL` points at an app that rejects the request | Confirm `STARTFUND_URL` is the app origin and that the key is valid there. |
| Tool result has `isError: true` with a validation message such as `Check the company or profile details.` | `invalidInput` in `lib/mcp-response.ts` | A field breaks a rule of the app, for example a profile description over 400 characters | The message names each field and its rule. Fix those fields and resend. |
| Tool result has `isError: true` and `Startfund did not answer within 30 seconds.` | `scripts/mcp-protocol.mjs:47` | Upstream is slow or unreachable. The fetch has a 30 second timeout | Check `/health` for `upstream`, then request that origin from the adapter host. |
| Connection refused, or no reply at all | `mcp-server/server.mjs:7`, `mcp-server/server.mjs:75-79` | Server is not running, the port is wrong, or the URL is stale | Start the adapter. Check `/health` on the expected port. Default is 8080. |
| `405`, `415`, `413`, or `404` | `mcp-server/server.mjs:9`, `mcp-server/server.mjs:28-41`, `mcp-server/server.mjs:48-57` | Wrong method (`GET /mcp`), wrong `content-type`, body over 1 MiB, or wrong path | Use `POST /mcp` with `content-type: application/json`, a body under 1 MiB, and the exact `/mcp` path. |
| Tool result has `isError: true` with a payments-disabled message from `create_checkout` | `app/api/account/checkout/route.ts`, `lib/billing.ts` | Stripe checkout is blocked account-side until identity verification passes | Do not retry. Report the message; it clears with no code change once Stripe verification completes. |

## What is not implemented

State plainly, because these gaps decide client compatibility:

- No server-sent events and no streaming. Every `POST /mcp` answer is one JSON body (`mcp-server/server.mjs:23-26`, `mcp-server/server.mjs:71-73`). `GET /mcp` returns `405` with `Allow: POST` (`mcp-server/server.mjs:52`). VERIFIED locally.
- JSON responses only. The server never sends `text/event-stream` (`mcp-server/README.md:240-242`).
- No per-client rate limit or quota at the MCP layer. `mcp-server/server.mjs` and `mcp-server/auth.mjs` contain no rate-limit state. The MCP-layer limits are the 1 MiB body cap (`mcp-server/server.mjs:9`, `mcp-server/server.mjs:28-41`), the 10 second discovery and JWKS timeouts (`mcp-server/auth.mjs:83`, `mcp-server/auth.mjs:100`), and the 30 second upstream timeout (`scripts/mcp-protocol.mjs:47`). Upstream Startfund quotas still apply: Pro keys get 500 update requests per UTC day with an 8 per minute burst (`README.md:76`, `scripts/mcp-protocol.mjs:4`). Infrastructure in front of the deployment may add limits. That is outside this repo and UNVERIFIED.
- No fine-grained public-tool authorization at the MCP layer. The remote server does separate public tools from operator tools, but any accepted non-admin credential can call every public tool. Plan gating happens upstream (Free 10/day, Pro 500/day), so an exhausted or unauthorized credential gets an `isError` result from `get_funding_updates`. The billing tools tighten this upstream instead: `create_checkout` and `get_billing_status` answer a `403` error result for any non-account credential, including operator API keys.
- No OAuth scope enforcement. `OAUTH_SCOPES` is advertised in metadata only. The gate does not check a `scope` claim (`mcp-server/auth.mjs:133-162`, `mcp-server/README.md:144-146`).
- No agent-token rejection by `sub_profile`. The WorkOS guide recommends that check and the gate does not implement it (`mcp-server/README.md:147-149`).
- No session state. Every `POST` is independent, and the server does not issue or read `Mcp-Session-Id`. There is no occurrence of that header in `mcp-server/` or `scripts/` (VERIFIED by search).
- No methods beyond `initialize`, `ping`, `tools/list`, and `tools/call`. Resources, prompts, logging, and completions return `-32601` (`scripts/mcp-protocol.mjs:28-58`). VERIFIED locally with `resources/list`.
- No CORS headers. Browser-based MCP clients cannot call this server directly. Responses do carry browser hardening headers: CSP `default-src 'none'; frame-ancestors 'none'; base-uri 'none'`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Strict-Transport-Security: max-age=63072000`, and a restrictive permissions policy (`mcp-server/server.mjs`).
- No batch support in the stdio bridge. It handles one JSON-RPC object per line, so a batch array is answered with `-32600 Invalid request` (`scripts/mcp.mjs:12-30`, `scripts/mcp-protocol.mjs`). The HTTP adapter does support batches (`mcp-server/server.mjs:64-70`).
- No OAuth end-to-end proof. See [OAuth status](#oauth-status).
- No shared-secret rotation or revocation beyond changing the environment variable and restarting.

## Deployment

The repository contains no Railway configuration file. The only Railway guidance in the repo is `mcp-server/README.md:189-212`. The build context is `mcp-server`, because the container copy of the protocol core sits beside `server.mjs` (`mcp-server/README.md:166-174`). The image copies `mcp-protocol.mjs`, `auth.mjs`, and `server.mjs`, runs as the unprivileged `node` user, exposes 8080, and healthchecks `/health` (`mcp-server/Dockerfile:6-12`).

Production facts, kept separate from repo facts:

- REPORTED: the remote MCP server runs on Railway in project `startfund-mcp`, service `mcp`. The project and service names are not recorded in the repo, so this was not re-checked.
- The gateway default upstream is that Railway container (`app/mcp/route.ts:6`). That is the repo-level record of the host.
- UNVERIFIED: the live commit, the current Railway environment variables, and the deployed tool count. The repo defines fourteen public tools and three operator tools (`scripts/mcp-protocol.mjs`) and the variables the code reads (`mcp-server/server.mjs:6-12`); a deployment can set them differently.

The published endpoint is `https://startfund.ironvale.llc/mcp`, set in `app/.well-known/_lib/discovery.ts` as `mcpEndpoint` and used by the discovery documents; `mcpCanonicalResource` keeps the OAuth audience on the app URL until `MCP_RESOURCE_URL`/`OAUTH_AUDIENCE` are retargeted together. The canonical URL is the fallback resource URL at `lib/mcp-oauth-options.ts:8`, and the gateway default upstream is the Railway container (`app/mcp/route.ts:6`). The Railway host still appears as a test fixture at `tests/oauth-as.test.ts:9`.

Direct upstream access needs this rollout order:

1. Generate one random `MCP_GATEWAY_SECRET` with at least 32 bytes of entropy.
2. Set it in the Vercel production environment first. The gateway then sends `x-startfund-gateway`, while upstreams that do not yet have the variable keep accepting requests.
3. Set the same value on the Node upstream deployment, which is the only MCP implementation.
4. Redeploy or restart the service. Verify `POST /mcp` through `https://startfund.ironvale.llc/mcp` and verify that a direct upstream request without the header answers `401`.

Until those environment changes are deployed, direct upstream access remains available to anyone who has a valid bearer credential. The trust secret is not a replacement for OAuth. It only proves that the request passed through the app gateway.
