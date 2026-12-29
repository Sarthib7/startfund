# Uptime monitors and status page

Companion to issue #322. Code ships a public `GET /api/health` that checks the
database. External monitors and the public status page are **owner dashboard
steps** (no GitHub Actions monitors).

## Endpoints to monitor

| Target | Expect | Notes |
| --- | --- | --- |
| `GET https://startfund.ironvale.llc/api/health` | `200` and JSON `ok: true` | App + Turso probe. Fail on `503`. |
| `GET https://startfund.ironvale.llc/` | `200` | Marketing site / edge. |
| MCP Railway `GET /health` | `200` and JSON `ok: true` | Upstream Node process. Prefer this over probing `/mcp` with a full initialize if you have the Railway URL in private monitor config. |
| `POST https://startfund.ironvale.llc/api/billing/webhook` with empty body | `400` | Proves the route is reachable. A `5xx` is an outage. Do **not** use GET (returns 404). |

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

## Status page

Publish the vendor status page and optionally link it from the legal footer in a
follow-up PR. Do not invent a custom status product in-app unless the vendor page
is insufficient.
