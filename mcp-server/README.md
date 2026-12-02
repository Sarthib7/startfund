# Startfund remote MCP server

HTTP (streamable JSON) adapter for the Startfund MCP tools. It reuses the same
protocol core as the stdio bridge in `scripts/mcp-protocol.mjs`, so both adapters
answer identically and share visitor cookie handling.

## Run locally

From the repo root:

```
STARTFUND_URL=http://127.0.0.1:3100 node mcp-server/server.mjs
```

`STARTFUND_URL` is required. `STARTFUND_API_KEY` is optional and only needed for
Pro tools such as `get_funding_updates`. The port comes from `PORT`, then
`MCP_PORT`, then `8080`.

Smoke test:

```
curl -s http://127.0.0.1:8080/health
curl -s -X POST http://127.0.0.1:8080/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
```

## Docker

Build from the repo root. The build context is the `mcp-server` directory, which
is why the protocol core is vendored beside `server.mjs` (a Docker build context
cannot reach `../scripts`). After editing `scripts/mcp-protocol.mjs`, refresh the
copy with:

```
cp scripts/mcp-protocol.mjs mcp-server/mcp-protocol.mjs
```

Build and run:

```
docker build -t startfund-mcp mcp-server
docker run --rm -p 8080:8080 \
  -e STARTFUND_URL=https://your-startfund-host \
  -e STARTFUND_API_KEY=optional-pro-bearer-key \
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
| `STARTFUND_API_KEY` | no | Pro bearer key. Store it as a secret. The key stays server-side and is never logged. |
| `PORT` | no | Railway injects it. The server falls back to `MCP_PORT`, then `8080`. |

Railway supplies the public domain. The MCP endpoint is `https://<domain>/mcp`
and the health check is `https://<domain>/health`.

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

Clients do not send the Startfund API key. The server attaches it to upstream
requests. The endpoint itself has no client authentication, so keep the URL
private or put it behind your own gateway if the Pro key must be protected.

## Endpoints

- `POST /mcp`: one JSON-RPC message or a batch array. Returns `application/json`
  (never SSE). Notifications return `202` with no body.
- `GET /health`: `{ok, tools, upstream, hasKey}`.

Request limits: bodies over 1 MB get `413`, a non-JSON `content-type` gets `415`,
and other methods on `/mcp` get `405`.
