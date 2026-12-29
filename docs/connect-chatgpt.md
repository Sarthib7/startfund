# Connect a DCR-only MCP client (ChatGPT)

Startfund's authorization server uses Client ID Metadata Documents (CIMD) by default. Some MCP clients, including ChatGPT custom connectors, still use Dynamic Client Registration (DCR). This guide turns DCR on with two environment flags, checks it through the discovery document, and turns it back off.

Written on 2026-12-02 against the uncommitted DCR work in this checkout. Repo claims cite `path:line`. Line numbers are current at the time of writing and can move. Package claims cite the installed `@better-auth/oauth-provider` 1.7.29 and `@better-auth/mcp` 1.7.29 under `node_modules/`. Behaviour marked VERIFIED was run in this checkout. Anything else is labelled.

## TL;DR

| Goal | Set on the Better Auth deployment |
| --- | --- |
| Keep the default (CIMD only, DCR off) | Nothing. This is the current state. |
| Advertise DCR, but only for clients that hold a Startfund session | `MCP_ALLOW_DCR=1` |
| Allow a DCR-only client such as ChatGPT | `MCP_ALLOW_DCR=1` and `MCP_ALLOW_UNAUTHENTICATED_DCR=1` |

Only the exact string value `1` enables a flag. Any other value, including `true`, counts as off (`lib/mcp-oauth-options.ts:19`, `lib/mcp-oauth-options.ts:28`).

To turn DCR off again, remove `MCP_ALLOW_DCR` and `MCP_ALLOW_UNAUTHENTICATED_DCR`, then redeploy. See [Turning it back off](#turning-it-back-off).

## The real option names in the installed package

The builder sets these `@better-auth/oauth-provider` options through `mcp()`. The names below are from the installed type declarations, not from memory.

| Option | Type | Default | Declared at |
| --- | --- | --- | --- |
| `allowDynamicClientRegistration` | `boolean` | `false` | `node_modules/@better-auth/oauth-provider/dist/oauth-DVZXNLyX.d.mts:1477`, default at `authorize-BNRNu0Vn.mjs:7373` |
| `allowUnauthenticatedClientRegistration` | `boolean` | `false` | `oauth-DVZXNLyX.d.mts:1462`, default at `authorize-BNRNu0Vn.mjs:7372` |
| `clientRegistrationDefaultApplicationType` | `"web" \| "native" \| "infer"` | `"web"` | `oauth-DVZXNLyX.d.mts:1578` |
| `clientRegistrationDefaultScopes` | `Scope[]` | `scopes` | `oauth-DVZXNLyX.d.mts:1530` |

The discovery field is `registration_endpoint` (`oauth-DVZXNLyX.d.mts:2826-2830`). The provider builds it only when `allowDynamicClientRegistration` is enabled (`authorize-BNRNu0Vn.mjs:3413`, `authorize-BNRNu0Vn.mjs:3465`).

The app's builder sets those options here:

- `lib/mcp-oauth-options.ts:21-39` builds the options from the environment.
- `lib/accounts.ts:164` passes `mcpPluginOptions(process.env)` to `mcp()`.
- With no flags, the options are exactly `loginPage`, `consentPage`, `resource`, and `scopes` (`tests/mcp-dcr.test.ts:68-85`).

The server still composes `cimd()` (`lib/accounts.ts:165`), so CIMD clients such as Claude keep working in every flag state. The tests assert that the resource, login page, and consent page do not change when DCR is enabled (`tests/mcp-dcr.test.ts:104-117`).

## Enable DCR for ChatGPT

1. Set both variables on the deployment that runs Better Auth, beside `BETTER_AUTH_URL`:

```sh
MCP_ALLOW_DCR=1
MCP_ALLOW_UNAUTHENTICATED_DCR=1
```

2. Redeploy or restart. The auth instance reads `process.env` when it is built (`lib/accounts.ts:164`), so a running instance does not pick up a changed variable.

3. Add the connector URL `https://startfund.ironvale.llc/mcp`. The client reads the protected-resource metadata, follows `authorization_servers` to the issuer, finds `registration_endpoint`, and registers itself.

Both flags are needed for a DCR-only client. The registration request comes from the client, not a browser, so it carries no Startfund session cookie. With only `MCP_ALLOW_DCR=1`, the endpoint answers `401` with `{"error_description":"Authentication required for client registration"}` (`tests/mcp-dcr.test.ts:139-141`, package gate at `authorize-BNRNu0Vn.mjs:5360`).

The session-backed path that `MCP_ALLOW_DCR=1` alone opens is not an operator approval step. This app sets no `clientPrivileges` hook, so the provider accepts any signed-in session for client creation (`authorize-BNRNu0Vn.mjs:3906-3917`, plugin list at `lib/accounts.ts:146-165`). VERIFIED by code read. Not exercised with a browser session in this checkout.

UNVERIFIED: a live ChatGPT custom connector. No ChatGPT account or connector was used to test this branch. The steps above follow the discovery and registration contracts that the tests and the installed package define.

## Verify with the discovery document

Get the issuer from the protected-resource metadata, then read discovery. The field is present only when DCR is enabled.

```sh
# The issuer the MCP resource advertises.
ISSUER=$(curl -s https://startfund.ironvale.llc/.well-known/oauth-protected-resource |
  jq -r '.authorization_servers[0]')
curl -s "$ISSUER/.well-known/openid-configuration" |
  jq '{registration_endpoint, client_id_metadata_document_supported}'
```

Expected output for each state:

| Flags | `registration_endpoint` | `client_id_metadata_document_supported` |
| --- | --- | --- |
| Neither flag | Absent from the JSON | `true` |
| `MCP_ALLOW_DCR=1` only | `<issuer>/oauth2/register` | `true` |
| Both flags | `<issuer>/oauth2/register` | `true` |

VERIFIED in this checkout by `tests/mcp-dcr.test.ts:119-132`. The test fetches the real discovery handler for all three states and asserts the key is absent in the default state and equals `${issuer}/oauth2/register` once DCR is enabled, with or without the second flag. A raw HTTP request was also used to confirm the absent key is omitted from the serialized JSON, not set to `null`.

The production issuer value is UNVERIFIED. `BETTER_AUTH_URL` decides the issuer and it is not in this repo. The existing `docs/mcp.md` records the local value as `<base origin>/api/auth`.

To prove registration itself, send a registration request with no credential:

```sh
curl -s -o /dev/stderr -w '%{http_code}\n' -X POST \
  "$ISSUER/oauth2/register" -H 'content-type: application/json' \
  -d '{"client_name":"dcr probe","redirect_uris":["http://127.0.0.1:1455/callback"],"grant_types":["authorization_code"],"response_types":["code"],"token_endpoint_auth_method":"none"}'
```

| Flags | Status | Body |
| --- | --- | --- |
| Neither | `403` | `{"error":"access_denied","error_description":"Client registration is disabled"}` |
| First flag only | `401` | `{"error_description":"Authentication required for client registration"}` |
| Both flags | `201` | The client metadata, with `"scope":"mcp:tools offline_access"`, `"application_type":"native"`, and `"resources":["https://startfund.ironvale.llc/mcp"]` |

VERIFIED by `tests/mcp-dcr.test.ts:134-158`, which asserts those exact statuses and bodies.

Do not run the `201` probe against production unless you want a real client row. With both flags set, any unauthenticated caller can create one. See the next section.

Additional app-level guards (see #329): registration rejects `client_name` values that impersonate Startfund, and `https` `redirect_uris` must use an allowlisted host (built-in MCP connector hosts plus `MCP_DCR_REDIRECT_HOST_ALLOWLIST`). Loopback `http` and private-use schemes stay allowed. The consent screen labels dynamically registered clients as **Unverified app** and never presents a spoofed Startfund name as trusted branding. Prefer CIMD when the client supports it.

## Why it is off by default

- CIMD is the identity mechanism that current MCP clients use. The official Better Auth docs say MCP deprecates DCR, so Better Auth never enables it implicitly. The installed package README says the same: "Dynamic Client Registration is disabled unless explicitly enabled" (`node_modules/@better-auth/mcp/README.md:11`). Docs: <https://better-auth.com/docs/plugins/mcp#optional-dcr-fallback>.
- Unauthenticated DCR lets anyone on the internet create a client. The caller chooses the client name, logo, and redirect URIs. No operator approves it. Each client is linked to the MCP resource (`node_modules/@better-auth/mcp/dist/index.mjs:186-187`).
- Registration is not access by itself. A person must still sign in and consent before any token is issued. The risk is consent phishing: an attacker can register a client with a misleading name and a redirect URI they control, then ask a person to authorize it. The package validates redirect URIs, but a registered `web` client can still use an arbitrary HTTPS callback (`authorize-BNRNu0Vn.mjs:5325-5345`). VERIFIED by code read.
- Scoped registration reduces the blast radius. These settings persist `["mcp:tools","offline_access"]` as the client's capability set (`lib/mcp-oauth-options.ts:16-17`, `:37`). The provider resolves the effective set as the union of `clientRegistrationDefaultScopes` and `clientRegistrationAllowedScopes`, and no `clientRegistrationAllowedScopes` is set (`authorize-BNRNu0Vn.mjs:5185-5187`). A DCR client therefore cannot request `openid` or `profile` at authorization, because the authorize endpoint rejects scopes outside `client.scopes` (`authorize-BNRNu0Vn.mjs:8793-8799`). A registration request that asks for `openid mcp:tools` is rejected with `400 {"error":"invalid_scope"}` (`tests/mcp-dcr.test.ts:155-157`). The authorization-side rejection is VERIFIED by code read only.
- The provider applies its own default rate limit to the registration path: 5 requests per 60 seconds (`authorize-BNRNu0Vn.mjs:8444-8446`). Better Auth enables rate limiting by default in production (`node_modules/better-auth/dist/context/create-context.mjs:173`). This app sets no `rateLimit` override, so the defaults apply. That limit slows scripted abuse. It does not approve clients. INFERRED: the limit is per instance and uses in-memory storage by default (`create-context.mjs:176`), so a multi-instance deployment can see more than 5 per minute in total.
- The app's beta gate does not cover the registration path. The proxy excludes `api/auth` (`proxy.ts:54`), so `/api/auth/oauth2/register` reaches Better Auth directly. The MCP gateway's OAuth gate is not involved either. VERIFIED by code read.

If a DCR client needs `openid`, that is a separate product decision. Raise `clientRegistrationDefaultScopes` or add `clientRegistrationAllowedScopes` in `lib/mcp-oauth-options.ts` and re-run the tests. Do not widen scopes in the same change as the flag.

## Turning it back off

1. Remove both variables from the deployment (or set each to any value other than `1`).
2. Redeploy or restart. The builder returns the default options again and discovery stops advertising `registration_endpoint` (`lib/mcp-oauth-options.ts:28`, `tests/mcp-dcr.test.ts:119-132`).
3. New registration requests answer `403 access_denied` again (`tests/mcp-dcr.test.ts:135-137`).

Turning the flags off does not delete clients that were already registered. The disabled state is a guard inside the registration endpoint only (`authorize-BNRNu0Vn.mjs:5353-5357`). The authorize and token endpoints keep reading the stored client row. VERIFIED by code read. So a previously registered client can still start an authorization flow after DCR is off, and the person must still sign in and consent.

Removing those rows needs direct database access. The provider's `/oauth2/delete-client` endpoint requires a session that owns the client (`authorize-BNRNu0Vn.mjs:6002-6017`), and an unauthenticated registration is stored with no user id (`authorize-BNRNu0Vn.mjs:5382-5387`). This app exposes no operator UI or script that deletes such clients. VERIFIED by code read. UNVERIFIED: whether the deployment has an out-of-band procedure for this.

## What this change does not do

- It does not set either flag in any committed environment file. The default stays CIMD only (VERIFIED: a search for `MCP_ALLOW_DCR` in `lib`, `tests`, `docs`, `scripts`, `app`, `mcp-server`, and `proxy.ts` matches only `lib/mcp-oauth-options.ts`, `tests/mcp-dcr.test.ts`, and this document).
- It does not change the login page, consent page, scopes, resource identifier, or token verification.
- It does not cover a live ChatGPT connector, rate-limit tuning, or client cleanup. Those stay UNVERIFIED or out of scope as noted above.
