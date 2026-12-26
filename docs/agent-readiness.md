# Agent readiness

Startfund is a private beta served from this repo at https://startfund.ironvale.llc. Most pages need a beta session. `proxy.ts` answers 401 for `/api/*` and redirects browser pages to `/login`. Every `/.well-known/*` path is public: the OAuth documents go to the auth handler, and the discovery documents have their own Next routes. The MCP gateway at `/mcp` and the skill documents at `/SKILL.md` and `/SKILLS.md` are also public (`proxy.ts:12`). The gateway carries its own OAuth gate, and agents must read the skill without a beta session.

## Shipped

- `/robots.txt` (`app/robots.ts`): allows the public pages for `*` and for the main search crawlers. It disallows `/app`, `/admin`, `/login`, `/api`, and `/s/`. It blocks the training crawlers and sends `Content-Signal: ai-train=no, search=yes, ai-input=yes`.
- `/sitemap.xml` (`app/sitemap.ts`): lists only the landing page. `/login`, `/admin/sign-in`, `/admin/access`, and the shared reports under `/s/` also bypass the session gate, but they are not search targets, so they stay out.
- Homepage `Link` header (`next.config.ts`): `</agent-markdown>; rel="alternate"; type="text/markdown"`.
- Markdown for Agents: `GET /` with `Accept: text/markdown` rewrites to `/agent-markdown` (`app/agent-markdown/route.ts`), which returns `text/markdown`. A request without that header still renders the HTML landing page.
- `/mcp` (`app/mcp/route.ts`): the public MCP entrypoint. It forwards to the internal MCP container, so the OAuth gate and the tools stay upstream. `proxy.ts:12` keeps it out of the beta gate.
- `/SKILL.md` and `/SKILLS.md` (`app/SKILL.md/route.ts`, `app/SKILLS.md/route.ts`): the skill document at two public paths, served as `text/markdown` from `app/.well-known/_lib/skill.ts`. Both responses use `Cache-Control: public, max-age=300`.
- `/.well-known/mcp/server-card.json` (`app/.well-known/mcp/server-card.json/route.ts`): SEP-2127 MCP Server Card, served as `application/mcp-server-card+json`. It names the app-domain MCP endpoint, `https://startfund.ironvale.llc/mcp`, and the four protocol versions the endpoint negotiates. The endpoint comes from the shared constant in `app/.well-known/_lib/discovery.ts`.
- `/.well-known/api-catalog` (`app/.well-known/api-catalog/route.ts`): RFC 9727 API catalog in Linkset format. It anchors the app-domain MCP endpoint, links the served `/SKILL.md` guide as `service-doc`, and links the internal MCP `/health` URL as `status`. Both targets come from `app/.well-known/_lib/discovery.ts`.
- `/.well-known/agent-skills/index.json` (`app/.well-known/agent-skills/index.json/route.ts`): Agent Skills Discovery RFC v0.2.0 index. It lists one `skill-md` skill, `startfund-funding-report`.
- `/.well-known/agent-skills/startfund-funding-report/SKILL.md` (`app/.well-known/agent-skills/startfund-funding-report/SKILL.md/route.ts`): the skill document the index describes, served as `text/markdown`.
- `/.well-known/ai-catalog.json` (`app/.well-known/ai-catalog.json/route.ts`): AI Catalog 0.9 manifest with one entry for the MCP server and one entry for the guide. Its `documentationUrl` and guide entry use the `/SKILL.md` URL, and both URLs come from the shared discovery constants. Served with `Access-Control-Allow-Origin: *`.
- OAuth discovery: `proxy.ts` hands `/.well-known/oauth-authorization-server*`, `/.well-known/openid-configuration`, and `/.well-known/oauth-protected-resource*` to the Better Auth handler. The issuer path is `<app origin>/api/auth` (`lib/accounts.ts:55-57`). Every discovery route above uses `Cache-Control: public, max-age=300`.
- WebMCP `registerTool` on `/pricing` (`app/pricing/webmcp.ts`): registers `startfund_subscribe` only when `document.modelContext.registerTool` exists (Chrome origin trial; `navigator.modelContext` was removed in Chrome 152), with `consequentialHint: true` so the browser shows its own confirmation before the page's own confirm card and checkout call. Shipped 2026-12-26 with the agent-payments branches.

## Proxy routing for /.well-known

`proxy.ts` used to send every `/.well-known/*` request into the Better Auth handler. That handler answers only OAuth documents, so any other well-known path became a 404. The delegation is now limited to the OAuth path prefixes listed above. Other `/.well-known/*` paths fall through with `NextResponse.next()` and stay public. The beta gate still covers the rest, except for the public MCP gateway and the skill documents listed above (`proxy.ts:11-12`). VERIFIED with `tests/discovery-docs.test.ts` and `tests/agent-ready.test.ts`; the live skill URLs returned 200 on 2026-12-02.

## Spec sources and field decisions

| Document | Source read | What is served | Note |
| --- | --- | --- | --- |
| MCP Server Card | `modelcontextprotocol/modelcontextprotocol` PR #2127 (SEP-2127, Final), which points at the `schema.ts` and `docs/discovery.md` files in `modelcontextprotocol/experimental-ext-server-card` | `$schema`, `name`, `version`, `description`, `title`, `websiteUrl`, `repository`, `remotes`, `_meta` | The extension's `schema.ts` is the field source. Cards may live at any unreserved URI. The extension recommends `<streamable-http-url>/server-card` and explicitly does not recommend `.well-known`; this task fixed `/.well-known/mcp/server-card.json`, which the schema allows. |
| API catalog | RFC 9727, RFC 9264, RFC 8631 | `linkset` array with one `anchor` and the `service-doc` and `status` relations | The RFC says the linkset SHOULD carry a `profile` parameter. It is omitted so the content type stays exactly `application/linkset+json`. No `service-desc` relation is claimed because no OpenAPI document is served. |
| Agent Skills | `cloudflare/agent-skills-discovery-rfc` v0.2.0 | `$schema`, `skills` with `name`, `type`, `description`, `url`, `digest` | The digest is computed in the route from the same constant the SKILL.md route serves. The route is prerendered, so the hash is computed at build time. The skill URL is absolute, which v0.2.0 allows. |
| AI catalog | `ards-project/ard-spec` v0.91 and the AI Catalog 0.9 document linked from `experimental-ext-server-card` | `specVersion: "0.9"`, `host`, `entries` with ARD entry terms | AI Catalog 0.9 defines `specVersion`, `host`, `entries`, and exactly one of `url` or `data` per entry. `representativeQueries` comes from the ARD entry model. AI Catalog 0.9 calls that an unrecognized member and forbids consumers from rejecting it. ARD v0.91 now prefers `/.well-known/ard.json` and treats this file as the predecessor path; this task fixed the `ai-catalog.json` path. |

Inferred field, stated because the Server Card schema has no requirement for it: the card carries the tool names under `_meta["llc.ironvale.startfund/tools"]`. SEP-2127 says cards do not enumerate primitives (tools, resources, prompts). The schema's `_meta` is the only spec-defined place for publisher metadata, so the tool list lives there and not in a new top-level field. The names are read from `scripts/mcp-protocol.mjs` at build time, not copied by hand.

The Server Card `name` is `llc.ironvale/startfund`, because the schema requires a reverse-DNS name with exactly one forward slash. Its `version` (`0.1.0`) and the last name label (`startfund`) match the `serverInfo` the server returns from `initialize`.

## Verification

Checked in the shared checkout on 2026-12-02. Line references were re-checked against `origin/main` at `52cedae`.

- `npx tsc --noEmit`: exit 0.
- `npm test`: 269 pass, 0 fail (VERIFIED 2026-12-02 in the shared checkout). The task baseline was 254 passing.
- `npm run build`: exit 0. The build lists the five discovery routes, `/SKILL.md`, and `/SKILLS.md` as static.
- The live origin served `/SKILL.md` and `/SKILLS.md` with HTTP 200 (VERIFIED with an HTTP fetch).

Previously verified when the routes were added, not re-run for this correction: a production start on a free port served the discovery routes and both OAuth routes with the expected content types, the digest in the skills index equaled `sha256sum` of the served SKILL.md, an unknown `/.well-known/*` path returned the public Next 404 page, and `/app` returned 307 to `/login`.

## Deferred

| Surface | Why it is deferred |
| --- | --- |
| DNS-AID records | DNS lives outside this repo and no AID records are published. |
| `/.well-known/ard.json` | ARD v0.91 prefers this path. This task specified `ai-catalog.json`; the newer path can be added later. |
| Homepage `Link` header for the API catalog | Next applies header rules for the same source with `setHeader`, so a second `Link` value replaces the markdown alternate. The catalog stays discoverable at its well-known path. |
| Server card `ETag` and `If-None-Match` | The extension says hosts SHOULD serve an entity tag. Not implemented yet. |

## Known gaps

- `docs/mcp.md` is the long-form guide and the app does not serve it. The `service-doc` target is `https://startfund.ironvale.llc/SKILL.md`, which the app serves; it returned 200 on 2026-12-02 (VERIFIED with an HTTP fetch). The guide and the served skill are separate documents now, so a reader of the catalog gets the shorter one.
- The `$schema` URL the Server Card schema requires, `https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`, returned 404 on 2026-12-02 (VERIFIED with an HTTP fetch). The value is kept because the schema requires that exact URI.
- This document describes the repository. It does not verify a deployment. Confirm the live routes with the deployment, not with this file.

## Least confident decisions

1. `specVersion: "0.9"` for the AI catalog. AI Catalog 0.9 is a release candidate, and the server card extension's examples show `"1.0"`. This follows the published 0.9 document.
2. The MCP Server Card path. `/.well-known/mcp/server-card.json` is allowed by the schema but is not the recommended location. The recommendation follows the public streamable-http URL, so it would be `https://startfund.ironvale.llc/mcp/server-card`. `app/mcp/route.ts` serves only `/mcp`, so this repo does not serve that path.
3. Tool names inside `_meta`. SEP-2127 says cards do not enumerate tools. A stricter reader could call any tool list a spec violation, even under `_meta`. The task requires the tool surface in the card, so this is the narrowest spec-defined place for it.
4. The guide as `service-doc`. The task says to use the docs page URL if one exists in the app. `/SKILL.md` now exists and is public, so the catalog points there. `docs/mcp.md` is the long-form source and is not served.
