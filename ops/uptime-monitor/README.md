# Startfund uptime monitor

Standalone Cloudflare Worker that probes Startfund every 2 minutes and posts
down/recovery alerts to the project's Telegram bot. It runs independently of
Vercel and the app, so it still alerts when Startfund itself is unavailable.

## Checks

| ID | Label | Request | Pass condition |
| --- | --- | --- | --- |
| `api-health` | API health | `GET /api/health` | `200` with JSON `ok: true` and `checks.database: "ok"` |
| `site` | Website | `GET /` | `200` |
| `billing-webhook` | Billing webhook | `POST /api/billing/webhook` with empty body | `400` |
| `mcp-gateway` | MCP gateway | `POST /mcp` JSON-RPC initialize | `401` with `x-startfund-via: gateway` |

Each request times out after 12 seconds. A check must fail twice in a row
(`FAILURE_THRESHOLD = 2`) before it is considered down. State is stored per
check in the `STATE` KV namespace under `check:<id>`. Down and recovery
transitions are only persisted after Telegram accepts the alert; a failed send
or missing Telegram config retries on the next cron tick. Non-alert failure
counters are still persisted.

## Configuration

Wrangler vars (see `wrangler.jsonc`):

- `HEALTH_BASE_URL` — defaults to `https://startfund.app`.
- `TELEGRAM_PROJECT_NAME` — defaults to `Startfund`; prefixed to every message.

Secrets (never commit):

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`

## Deploy

From this directory (`ops/uptime-monitor`):

```sh
npx wrangler kv namespace create STATE
# paste the returned id into wrangler.jsonc (replace REPLACE_WITH_KV_NAMESPACE_ID)
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler deploy
```

The cron trigger `*/2 * * * *` runs `scheduled`, which calls `runMonitor`.
`GET /health` on the worker returns `{"ok":true}` for a quick liveness check;
other routes return `404`.

## Tests

From the repo root:

```sh
npx tsx --import ./scripts/test-env.mjs --test ops/uptime-monitor/tests/uptime-monitor.test.ts
```
