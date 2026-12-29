# Uptime monitors and status page

Companion to issue #322. Code ships a public `GET /api/health` that checks the
database. External monitors and the public status page are **owner dashboard
steps** (no GitHub Actions monitors).

## Endpoints to monitor

| Target | Expect | Notes |
| --- | --- | --- |
| `GET https://startfund.app/api/health` | `200` and JSON `ok: true` | App + Turso probe. Fail on `503`. |
| `GET https://startfund.app/` | `200` | Marketing site / edge. |
| MCP Railway `GET /health` | `200` and JSON `ok: true` | Upstream Node process. Prefer this over probing `/mcp` with a full initialize if you have the Railway URL in private monitor config. |
| `POST https://startfund.app/api/billing/webhook` with empty body | `400` | Proves the route is reachable. A `5xx` is an outage. Do **not** use GET (returns 404). |

Optional MCP gateway check without Railway URL: `POST /mcp` with
`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"uptime","version":"1"}}}`
and `content-type: application/json` expecting **401** with header
`x-startfund-via: gateway` (auth required means the gateway and upstream path are up).

## Recommended free vendors

- **Better Stack** (free tier): monitors + public status page
- **UptimeRobot** (free): up to 50 monitors + status page
- **Uptime Kuma** (self-host): ~VPS cost only

Cost: **$0** on Better Stack / UptimeRobot free tiers.

## Alerting

Send alerts to the owner email used for `TEAM_ALERTS_EMAIL` (or a phone/Telegram
channel). Prefer “down for 2+ minutes” to avoid Vercel cold-start noise on
`/api/health`.

## Cloudflare Worker uptime monitor

`ops/uptime-monitor` is a standalone Cloudflare Worker that keeps watching even
when Startfund is down. It runs on a Cron Trigger every 2 minutes and alerts the
project Telegram bot on down/recovery transitions.

- **Checks**: `GET /api/health` (200 with JSON `ok: true` and `checks.database: "ok"`), `GET /` (200), `POST /api/billing/webhook` with empty body (400), and `POST /mcp` JSON-RPC initialize (401 with `x-startfund-via: gateway`). Each request times out after 12 seconds.
- **Threshold**: a check must fail twice in a row (2-failure threshold) before it is considered down, so one blip does not alert.
- **Telegram cards**: one combined HTML message lists every newly down check (reason and consecutive failure count), and one combined recovery message lists every recovered check (HTTP status, latency, and downtime minutes). Link previews are disabled; sends retry on the next cron run if Telegram fails or is unconfigured.
- **KV binding**: `STATE` stores per-check state under `check:<id>` (`{ failures, down, downSince, lastFailureAt }`). Alert-gated transitions are only saved after Telegram accepts the message.
- **Env and secrets**: vars `HEALTH_BASE_URL` (default `https://startfund.app`) and `TELEGRAM_PROJECT_NAME` (default `Startfund`) live in `wrangler.jsonc`; secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` are set with Wrangler.
- **Deploy steps** (from `ops/uptime-monitor`):
  1. `npx wrangler kv namespace create STATE` and replace `REPLACE_WITH_KV_NAMESPACE_ID` in `wrangler.jsonc` with the returned id.
  2. `npx wrangler secret put TELEGRAM_BOT_TOKEN` and `npx wrangler secret put TELEGRAM_CHAT_ID`.
  3. `npx wrangler deploy`.
  4. Verify with `npx wrangler tail` and `GET /health` on the Worker.

Keep the monitor config private; no GitHub Actions monitors either way.

## Status page

Publish the vendor status page and optionally link it from the legal footer in a
follow-up PR. Do not invent a custom status product in-app unless the vendor page
is insufficient.
