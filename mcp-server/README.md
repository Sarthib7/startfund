# Startfund remote MCP server

HTTP (streamable JSON) adapter for the Startfund MCP tools. It reuses the same
protocol core as the stdio bridge in `scripts/mcp-protocol.mjs`, so both adapters
answer identically and share visitor cookie handling.

## Run locally

From the repo root:

```
STARTFUND_URL=http://127.0.0.1:3100 node mcp-server/server.mjs
```

`STARTFUND_URL` is required. `STARTFUND_API_KEY` is optional and only needed in
shared-secret and open modes, where it is the upstream credential. OAuth mode
forwards the caller's bearer token instead, so no shared key is needed there.
The port comes from `PORT`, then `MCP_PORT`, then `8080`.

Smoke test:

```
curl -s http://127.0.0.1:8080/health
curl -s -X POST http://127.0.0.1:8080/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

## Auth modes

The gate lives in `mcp-server/auth.mjs`. It applies to `POST /mcp`. `/health` and
the protected-resource metadata endpoint stay public. The mode comes from the
environment, first match wins:

1. `OAUTH_ISSUER` set: OAuth mode. Every request needs `Authorization: Bearer <jwt>`.
2. Else `MCP_SHARED_SECRET` set: shared-secret mode. Every request needs
   `x-mcp-token: <secret>`, compared in constant time.
3. Else: open mode. The endpoint stays public, exactly as before.

`/health` reports the mode as `auth`: `"oauth"`, `"shared-secret"`, or `"open"`.
It reports the upstream credential as `upstreamAuth`: `"user-token"` in OAuth
mode and `"service-key"` in the other modes. It never echoes the shared secret,
the caller token, or any issuer secret.

### OAuth resource server

- `GET /.well-known/oauth-protected-resource` returns the RFC 9728 document:
  `{resource, authorization_servers, bearer_methods_supported, scopes_supported}`.
  It is served in every mode. Without `OAUTH_ISSUER`, `authorization_servers` is
  `[]`.
- A rejected request gets `401` with a JSON-RPC error `-32001` and a
  `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`
  header. When a bearer token was present but failed, the header also carries
  `error="invalid_token"` and a short `error_description`.
- The gate verifies RS256 and ES256 JWTs with `node:crypto` only. It reads
  `jwks_uri` from `<OAUTH_ISSUER>/.well-known/openid-configuration` once,
  caches keys by `kid` for 10 minutes, and refetches once on an unknown `kid`.
  It rejects `alg: none`, checks `iss`, checks `exp` and `nbf` with 60 seconds
  of clock skew leeway, and checks the audience. `OAUTH_AUDIENCE` sets the
  expected audience. Without it, `aud` must contain the request's resource URL.
- Tokens are never logged.
- In OAuth mode the adapter calls the upstream API with the caller's own bearer
  token, not a shared service key. The app verifies that token again (signature,
  issuer, MCP resource audience, expiry, and `mcp:tools` when the token carries
  scopes) and identifies the user from its `sub`, so no shared key is needed
  (`lib/mcp-token.ts`, `lib/usage.ts`). `/health` shows `upstreamAuth:
  "user-token"`.
- In shared-secret and open modes the adapter keeps using `STARTFUND_API_KEY`
  as the upstream credential, and `/health` shows `upstreamAuth: "service-key"`.

### Shared-secret mode

Set `MCP_SHARED_SECRET` to a long random value, for example
`openssl rand -hex 32`. Clients send it in `x-mcp-token`. This mode is for a
private deployment or an interim rollout. Upstream requests keep using
`STARTFUND_API_KEY`; the shared secret is never forwarded. The mode does not
advertise an OAuth authorization server: the metadata document has an empty
`authorization_servers` array.

## WorkOS AuthKit setup (OAuth mode)

Sources used below:

- AuthKit MCP guide: https://workos.com/docs/authkit/mcp
- Connect OIDC metadata reference: https://workos.com/docs/reference/workos-connect/metadata/openid-configuration
- Connect authorization code grant and access token claims: https://workos.com/docs/reference/workos-connect/token/authorization-code-grant
- Connect OAuth guide: https://workos.com/docs/authkit/connect/oauth

Steps marked VERIFIED come from those pages. Anything marked UNVERIFIED was not
confirmed there.

1. Find your AuthKit domain. The WorkOS docs call it `authkit_domain`. Its OIDC
   discovery document returns `"issuer": "https://authkit_domain"` and
   `"jwks_uri": "https://authkit_domain/oauth2/jwks"`. (VERIFIED, metadata
   reference.) The Connect OAuth guide uses the form
   `https://<subdomain>.authkit.app` for that domain. (VERIFIED, Connect OAuth
   guide.)
2. Turn on Client ID Metadata Document in the WorkOS Dashboard under Connect,
   Configuration. MCP clients use it to register themselves. Dynamic Client
   Registration is available as the older registration path for clients that do
   not support Client ID Metadata Document. (VERIFIED, MCP guide.)
3. Add your MCP endpoint URL to the WorkOS Dashboard as a Resource Indicator.
   Multiple URLs are allowed. AuthKit mints access tokens whose `aud` claim is
   the requested `resource`. If no Resource Indicator is configured, `aud` is
   the environment client ID and the `resource` parameter is ignored.
   (VERIFIED, MCP guide.)
4. Optional: open the "..." menu next to the Resource Indicator and select "Set
   as default". Clients that omit `resource` then get the default audience. The
   default only applies to clients registered through Client ID Metadata
   Document or Dynamic Client Registration, not to applications created by hand
   in the dashboard. (VERIFIED, MCP guide.)
5. Set these server variables:

| Variable | Value |
| --- | --- |
| `OAUTH_ISSUER` | The AuthKit issuer, for example `https://<subdomain>.authkit.app`. No trailing slash. |
| `MCP_RESOURCE_URL` | The exact MCP endpoint URL registered in step 3, for example `https://mcp.example.com/mcp`. |
| `OAUTH_AUDIENCE` | Optional. Set it to pin one audience. Leave it unset to require the resource URL in `aud`. |
| `OAUTH_SCOPES` | Optional. Space or comma separated scopes advertised in the metadata. Default `mcp:tools`. |

6. Keep these strings in exact agreement:
   - The `resource` field in `/.well-known/oauth-protected-resource` must equal
     the registered Resource Indicator. WorkOS says it "should be the same value
     as the `resource` field in your server's metadata endpoint". (VERIFIED, MCP
     guide.) A trailing slash, scheme, or case difference breaks audience
     verification.
   - The metadata URL in the `WWW-Authenticate` challenge is the request origin
     plus `/.well-known/oauth-protected-resource`. It must be reachable at the
     same public origin the MCP client calls. The server builds it from
     `x-forwarded-proto` and `x-forwarded-host`/`host`, so terminate TLS before
     the server. Keep the public origin stable.
   - `OAUTH_ISSUER` must equal the token `iss` exactly.
   - WorkOS access tokens are RS256 JWTs with a `kid` header, and `iss`,
     `aud`, `exp`, and `iat` claims. (VERIFIED, access token claims reference.)

Notes and gaps:

- WorkOS documents token verification with `jwtVerify` against the environment
  JWKS, with `issuer` and `audience` set. (VERIFIED, MCP guide.)
- AuthKit's OIDC metadata advertises `id_token_signing_alg_values_supported:
  ["RS256"]`. (VERIFIED, metadata reference.) Whether AuthKit signs access
  tokens with ES256 is UNVERIFIED. The gate accepts both RS256 and ES256.
- AuthKit's metadata lists `scopes_supported: ["email", "offline_access",
  "openid", "profile"]`. (VERIFIED, metadata reference.) Whether AuthKit
  accepts `mcp:tools` or custom MCP scopes is UNVERIFIED. `OAUTH_SCOPES` is
  advertised in the protected-resource metadata only. The gate does not check a
  `scope` claim.
- WorkOS recommends that a resource server reject agent tokens by checking
  `sub_profile === "ai_agent"`. (VERIFIED, MCP guide.) This gate does not
  implement that check.
- The WorkOS docs do not document dashboard configuration for the
  protected-resource metadata URL itself. MCP clients read it from the 401
  challenge. Whether WorkOS configuration must list that URL is UNVERIFIED.
- `OAUTH_ISSUER` wins over `MCP_SHARED_SECRET`. Unset `OAUTH_ISSUER` to use the
  shared-secret gate.

Minimal check after setting `OAUTH_ISSUER`:

```
curl -s http://127.0.0.1:8080/health
curl -s http://127.0.0.1:8080/.well-known/oauth-protected-resource
curl -si -X POST http://127.0.0.1:8080/mcp -H 'content-type: application/json' -d '{}'
```

## Docker

Build from the repo root. The build context is the `mcp-server` directory, which
is why the protocol core is vendored beside `server.mjs` (a Docker build context
cannot reach `../scripts`). The `Dockerfile` copies `mcp-protocol.mjs`,
`auth.mjs`, and `server.mjs`. After editing `scripts/mcp-protocol.mjs`, refresh
the copy with:

```
cp scripts/mcp-protocol.mjs mcp-server/mcp-protocol.mjs
```

Build and run:

```
docker build -t startfund-mcp mcp-server
docker run --rm -p 8080:8080 \
  -e STARTFUND_URL=https://your-startfund-host \
  -e STARTFUND_API_KEY=optional-shared-operator-key \
  startfund-mcp
```

The image runs as the built-in unprivileged `node` user, exposes 8080, and has a
`HEALTHCHECK` against `/health`.

## Railway

Create a service from this repository, then:

1. Set the service **Root Directory** to `mcp-server`. This makes the Docker build
   context the `mcp-server` directory, as the Dockerfile expects. Leave the
   Dockerfile path at its default.
2. Set these variables:

| Variable | Required | Notes |
| --- | --- | --- |
| `STARTFUND_URL` | yes | Public origin of the Startfund app, for example `https://startfund.app` |
| `STARTFUND_API_KEY` | no | Shared operator key. Used for upstream requests in shared-secret and open modes. Not needed in OAuth mode, where the caller's token is forwarded. Store it as a secret. The key stays server-side and is never logged. |
| `PORT` | no | Railway injects it. The server falls back to `MCP_PORT`, then `8080`. |
| `OAUTH_ISSUER` | no | AuthKit issuer. Setting it turns on OAuth mode. |
| `OAUTH_AUDIENCE` | no | Expected token audience. Store it as a plain variable. |
| `MCP_RESOURCE_URL` | no | Exact public MCP endpoint registered as a Resource Indicator. |
| `OAUTH_SCOPES` | no | Advertised scopes. Default `mcp:tools`. |
| `MCP_SHARED_SECRET` | no | Shared-secret gate. Store it as a secret. Used only when `OAUTH_ISSUER` is unset. |
| `MCP_GATEWAY_SECRET` | no | Gateway trust secret. When set, `POST /mcp` needs the exact `x-startfund-gateway` value. Set the same secret on the public app gateway. Store it as a secret. |

Railway supplies the public domain. The MCP endpoint is `https://<domain>/mcp`
and the health check is `https://<domain>/health`. Railway terminates TLS and
sets `x-forwarded-proto`, so the 401 challenge and the metadata document use the
public origin.

## Client config

Streamable HTTP MCP client (Claude Desktop, Cursor, and similar):

```json
{
  "mcpServers": {
    "startfund": {
      "type": "http",
      "url": "https://<your-railway-domain>/mcp"
    }
  }
}
```

Clients never send the Startfund operator key. In OAuth mode the adapter
forwards the caller's own bearer token upstream, so the API identifies the user
and no shared key is needed. With `OAUTH_ISSUER` set, MCP clients discover the
authorization server from the metadata endpoint and send a bearer token. With
`MCP_SHARED_SECRET` set, the client must add `x-mcp-token`, and the adapter
keeps using `STARTFUND_API_KEY` upstream. With neither set the endpoint is open
and also uses `STARTFUND_API_KEY` upstream, so keep the URL private or put it
behind your own gateway.

## Endpoints

- `POST /mcp`: one JSON-RPC message or a batch array. Returns `application/json`
  (never SSE). Notifications return `202` with no body. Requires the active auth
  credential when a mode is configured. When `MCP_GATEWAY_SECRET` is set, it also
  requires the exact `x-startfund-gateway` value. `/health` and the metadata
  document stay public so deployment checks and OAuth discovery keep working.
- `GET /health`: `{ok, tools, upstream, hasKey, auth, upstreamAuth}`. `upstreamAuth`
  is `"user-token"` in OAuth mode and `"service-key"` in the other modes.
- `GET /.well-known/oauth-protected-resource`: RFC 9728 protected-resource
  metadata. Served in every mode.

Request limits: bodies over 1 MB get `413`, a non-JSON `content-type` gets `415`,
and other methods on `/mcp` get `405`.
