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
(`FAILURE_THRESHOLD = 2`) before it is considered down.

## State and persistence

State is stored per check in a Durable Object (`MonitorState`, bound as
`MONITOR` in `wrangler.jsonc`) under key `check:<id>`. The DO binding and
its `migrations` entry live in `wrangler.jsonc`; Wrangler applies Durable Object
migrations automatically on `wrangler deploy`, so there is no separate migration
command to run.

Persist rules:

- Down and recovery transitions are only persisted after Telegram accepts the
  alert; a failed send or missing Telegram config retries on the next cron tick.
- Non-alert failure counters (failed checks below the threshold) are still
  persisted.
- Steady states never write: when a check's status and failure count are
  unchanged from stored state (for example a healthy check that stays healthy, or
  a check that stays down), the monitor skips the storage write entirely. Writes
  happen only when a failure counter changes or a transition is committed after a
  successful Telegram send.

## Configuration

Wrangler vars (see `wrangler.jsonc`):

- `HEALTH_BASE_URL` — defaults to `https://startfund.app`.
- `TELEGRAM_PROJECT_NAME` — defaults to `Startfund`; prefixed to every message.

Bindings:

- `MONITOR` — Durable Object namespace bound to the `MonitorState` class
  (declared in `wrangler.jsonc` together with its `migrations` entry, which
  Wrangler applies automatically on deploy).

The old `STATE` KV namespace is no longer used by the monitor.

Secrets (never commit):

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_CHAT_ID`

## Deploy

From this directory (`ops/uptime-monitor`):

```sh
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npx wrangler deploy
```

No namespace or storage creation step is needed. `wrangler deploy` applies the
Durable Object `migrations` declared in `wrangler.jsonc` automatically, creating
the `MonitorState` namespace that backs the `MONITOR` binding.

The previous `STATE` KV namespace is unused and can be deleted once the Durable
Object version is live, from the Cloudflare dashboard. Stored KV state is not
migrated — checks start fresh.

Note that steady states are write-free: a check whose status and failure count
are unchanged does not touch Durable Object storage, so only failure-count
increments and alert-confirmed down/recovery transitions are persisted.

The cron trigger `*/2 * * * *` runs `scheduled`, which calls `runMonitor`.
`GET /health` on the worker returns `{"ok":true}` for a quick liveness check;
other routes return `404`.

## Tests

From the repo root:

```sh
npx tsx --import ./scripts/test-env.mjs --test ops/uptime-monitor/tests/uptime-monitor.test.ts
```
