# Agent readiness

Startfund is a private beta served from this repo at https://startfund.ironvale.llc. Most pages need a beta session. `proxy.ts` answers 401 for `/api/*` and redirects browser pages to `/login`.

## Shipped

- `/robots.txt` (`app/robots.ts`): allows the public pages for `*` and for the main search crawlers. It disallows `/app`, `/admin`, `/login`, `/api`, and `/s/`. It blocks the training crawlers and sends `Content-Signal: ai-train=no, search=yes, ai-input=yes`.
- `/sitemap.xml` (`app/sitemap.ts`): lists only the landing page, because that is the one HTML page the proxy serves without a session.
- Homepage `Link` header (`next.config.ts`): `</agent-markdown>; rel="alternate"; type="text/markdown"`. The `api-catalog` and `service-doc` links were left out because neither target exists in this repo.
- Markdown for Agents: `GET /` with `Accept: text/markdown` rewrites to `/agent-markdown` (`app/agent-markdown/route.ts`), which returns `text/markdown`. A request without that header still renders the HTML landing page.

## Deferred

| Surface | Why it is deferred |
| --- | --- |
| `/.well-known/mcp/server-card.json` | The MCP server URL stays private until OAuth is configured. |
| `/.well-known/ai-catalog.json` | It would list the MCP server, and that URL stays private until OAuth is configured. |
| `/.well-known/api-catalog` | The HTTP API is beta-gated, so there is no public API catalog to describe. |
| `/.well-known/agent-skills/index.json` | No public agent skills are published yet, so there is nothing to index. |
| WebMCP `registerTool` | WebMCP is experimental. |
| DNS-AID records | DNS lives outside this repo and no AID records are published. |

The MCP server URL is not published in the agent discovery files.
