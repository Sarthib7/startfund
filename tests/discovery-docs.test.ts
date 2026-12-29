import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { publicSpecs, respond } from "../scripts/mcp-protocol.mjs";
import { GET as aiCatalog } from "../app/.well-known/ai-catalog.json/route";
import { GET as apiCatalog } from "../app/.well-known/api-catalog/route";
import { GET as skillsIndex } from "../app/.well-known/agent-skills/index.json/route";
import { GET as skillDoc } from "../app/.well-known/agent-skills/startfund-funding-report/SKILL.md/route";
import { GET as serverCard } from "../app/.well-known/mcp/server-card.json/route";
import * as discovery from "../app/.well-known/_lib/discovery";

// The auth instance and the database open lazily, so setting these before the
// first accountAuth() call is enough. The issuer path matches production.
process.env.RADAR_DB_PATH = ":memory:";
process.env.BETTER_AUTH_SECRET = "test-only-discovery-secret-with-32-bytes";
process.env.BETTER_AUTH_URL = "https://startfund.app/api/auth";
process.env.MCP_RESOURCE_URL = discovery.mcpEndpoint;

const shared = globalThis as typeof globalThis & { AsyncLocalStorage?: typeof AsyncLocalStorage };
shared.AsyncLocalStorage ??= AsyncLocalStorage;

const { default: proxy } = await import("../proxy");

const jsonBody = async (handler: () => Response | Promise<Response>) => await (await handler()).json();
const initialize = (protocolVersion: string) => ({
 jsonrpc: "2.0",
 id: 1,
 method: "initialize",
 params: { protocolVersion, capabilities: {}, clientInfo: { name: "discovery-docs-test", version: "1.0.0" } },
});
const offline = { url: "http://127.0.0.1:9", fetchImpl: () => { throw new Error("network must not be touched"); } };

const jsonRoutes: Array<[string, string, () => Response | Promise<Response>, string]> = [
 ["MCP server card", discovery.serverCardPath, serverCard, "application/mcp-server-card+json"],
 ["API catalog", discovery.apiCatalogPath, apiCatalog, "application/linkset+json"],
 ["Agent Skills index", discovery.skillsIndexPath, skillsIndex, "application/json"],
 ["AI catalog", discovery.aiCatalogPath, aiCatalog, "application/ai-catalog+json"],
];

test("each discovery route returns 200, its exact content type and a public 300 second cache", async () => {
 for (const [label, path, handler, contentType] of jsonRoutes) {
  const response = await handler();
  assert.equal(response.status, 200, `${label} status`);
  assert.equal(response.headers.get("content-type"), contentType, `${label} content type`);
  assert.equal(response.headers.get("cache-control"), "public, max-age=300", `${label} cache policy`);
  const document = await response.json();
  assert.equal(typeof document, "object", `${path} must be valid JSON`);
  assert.notEqual(document, null, `${path} must be valid JSON`);
 }
});

test("the server card follows the SEP-2127 schema and matches the live MCP server", async () => {
 const card = await jsonBody(serverCard);
 // Every top-level member is one the schema defines. No invented fields.
 assert.deepEqual(
  Object.keys(card).sort(),
  ["$schema", "_meta", "description", "name", "remotes", "repository", "title", "version", "websiteUrl"],
 );
 assert.equal(card.$schema, "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json");
 assert.equal(card.name, discovery.serverCardName);
 assert.match(card.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
 assert.ok(card.version.length > 0 && card.version.length <= 255);
 assert.ok(card.description.length >= 1 && card.description.length <= 100);
 assert.equal(card.title, "Startfund");

 // The identity a client sees from server/discover must not contradict the card.
 const init = await respond(initialize("2025-11-25"), offline);
 const serverInfo = init.result.serverInfo;
 assert.equal(card.version, serverInfo.version);
 assert.equal(card.name, `llc.ironvale/${serverInfo.name}`);

 const [remote, ...others] = card.remotes;
 assert.equal(others.length, 0);
 assert.equal(remote.type, "streamable-http");
 assert.equal(remote.url, discovery.mcpEndpoint);
 assert.equal(remote.url, "https://startfund.app/mcp");
 assert.equal(new URL(remote.url).origin, "https://startfund.app", "the published endpoint lives on the app origin");
 for (const protocolVersion of remote.supportedProtocolVersions) {
  const probe = await respond(initialize(protocolVersion), offline);
  assert.equal(probe.result.protocolVersion, protocolVersion, `${protocolVersion} must be negotiated`);
 }

 // The schema has no primitive field, so the tool names are publisher metadata.
 assert.equal("capabilities" in card, false);
 assert.equal("tools" in card, false);
 const tools = card._meta[discovery.serverCardToolsKey];
 assert.ok(Array.isArray(tools));
 assert.deepEqual(tools, (publicSpecs as Array<{ name: string }>).map((tool) => tool.name));

 const response = await serverCard();
 assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("the API catalog linkset anchors the MCP endpoint and names documented relations", async () => {
 const catalog = await jsonBody(apiCatalog);
 assert.ok(Array.isArray(catalog.linkset));
 assert.equal(catalog.linkset.length, 1);
 const [entry] = catalog.linkset;
 assert.equal(entry.anchor, discovery.mcpEndpoint);
 assert.equal(entry.anchor, "https://startfund.app/mcp");
 assert.deepEqual(entry["service-doc"], [{ href: discovery.guideUrl, type: "text/markdown" }]);
 assert.deepEqual(entry.status, [{ href: discovery.mcpHealthUrl, type: "application/json" }]);
 // No OpenAPI document is served, so no service-desc relation is claimed.
 assert.equal("service-desc" in entry, false);
 const knownLinks = new Set([discovery.guideUrl, discovery.mcpHealthUrl]);
 for (const relation of [...entry["service-doc"], ...entry.status]) {
  const target = new URL(relation.href);
  assert.equal(target.protocol, "https:", relation.href);
  assert.ok(knownLinks.has(relation.href), `${relation.href} must be a documented constant`);
 }
 assert.equal(discovery.mcpHealthUrl, "https://mcp-production-e2dfd411.up.railway.app/health");
 // Health stays on the internal server; only /mcp is public through the app.
 assert.notEqual(new URL(discovery.mcpHealthUrl).origin, discovery.origin);
});

test("the Agent Skills digest is the sha256 of the SKILL.md the route serves", async () => {
 const index = await jsonBody(skillsIndex);
 assert.equal(index.$schema, "https://schemas.agentskills.io/discovery/0.2.0/schema.json");
 assert.ok(Array.isArray(index.skills));
 assert.equal(index.skills.length, 1);
 const [skill] = index.skills;
 assert.equal(skill.name, discovery.skillName);
 assert.match(skill.name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
 assert.equal(skill.type, "skill-md");
 assert.ok(skill.description.length > 0 && skill.description.length <= 1024);
 assert.equal(skill.url, discovery.skillUrl);
 assert.match(skill.digest, /^sha256:[0-9a-f]{64}$/);

 const document = await skillDoc();
 assert.equal(document.status, 200);
 assert.match(document.headers.get("content-type") ?? "", /^text\/markdown/);
 const markdown = await document.text();
 const servedDigest = createHash("sha256").update(markdown, "utf8").digest("hex");
 assert.equal(skill.digest, `sha256:${servedDigest}`);

 const frontmatter = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(markdown);
 assert.ok(frontmatter, "SKILL.md must start with YAML frontmatter");
 assert.equal(frontmatter[1], skill.name);
 assert.equal(frontmatter[2], skill.description);
});

test("the AI catalog manifest lists the MCP server and the guide with ARD identifiers", async () => {
 const catalog = await jsonBody(aiCatalog);
 assert.deepEqual(Object.keys(catalog).sort(), ["entries", "host", "specVersion"]);
 assert.equal(catalog.specVersion, "0.9");
 assert.equal(typeof catalog.host.displayName, "string");
 assert.equal(catalog.host.identifier, "startfund.app");
 assert.equal(catalog.host.documentationUrl, discovery.guideUrl);
 assert.equal(catalog.entries.length, 2);
 for (const entry of catalog.entries) {
  assert.match(entry.identifier, /^urn:air:startfund\.app:[^:]+$/);
  assert.equal(typeof entry.displayName, "string");
  assert.match(entry.type, /^[a-z]+\/[a-z0-9.+-]+$/);
  const hasUrl = Object.hasOwn(entry, "url");
  const hasData = Object.hasOwn(entry, "data");
  assert.equal(hasUrl !== hasData, true, "an entry carries exactly one of url or data");
  assert.ok(Array.isArray(entry.representativeQueries));
  assert.ok(entry.representativeQueries.length >= 2 && entry.representativeQueries.length <= 5);
  for (const query of entry.representativeQueries) assert.equal(typeof query, "string");
  assert.equal(new URL(entry.url).protocol, "https:");
 }
 const [server, guide] = catalog.entries;
 assert.equal(server.type, "application/mcp-server-card+json");
 assert.equal(server.url, discovery.serverCardUrl);
 assert.equal(guide.type, "text/markdown");
 assert.equal(guide.url, discovery.guideUrl);

 const response = await aiCatalog();
 assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("the OAuth discovery documents still reach the auth handler after the well-known split", async () => {
 assert.equal(discovery.apiOrigin, "https://api.startfund.app");
 assert.equal(discovery.apiBaseUrl, "https://api.startfund.app/v1");
 const authorization = await proxy(
  new NextRequest(`${discovery.origin}/.well-known/oauth-authorization-server/api/auth`),
 );
 assert.equal(authorization.status, 200);
 const document = await authorization.json();
 assert.equal(document.issuer, `${discovery.origin}/api/auth`);
 assert.equal(document.authorization_endpoint, `${discovery.origin}/api/auth/oauth2/authorize`);
 assert.equal(document.token_endpoint, `${discovery.origin}/api/auth/oauth2/token`);

 const protectedResource = await proxy(
  new NextRequest(`${discovery.origin}/.well-known/oauth-protected-resource`),
 );
 assert.equal(protectedResource.status, 200);
 const metadata = await protectedResource.json();
 assert.equal(metadata.resource, discovery.mcpEndpoint);
 assert.deepEqual(metadata.authorization_servers, [`${discovery.origin}/api/auth`]);
});

test("non-OAuth well-known paths bypass the auth handler and stay public", async () => {
 const paths = [
  discovery.serverCardPath,
  discovery.apiCatalogPath,
  discovery.skillsIndexPath,
  discovery.aiCatalogPath,
  discovery.skillPath,
  "/.well-known/unknown-discovery",
 ];
 for (const path of paths) {
  const response = await proxy(new NextRequest(`${discovery.origin}${path}`));
  assert.equal(response.status, 200, `${path} must not be gated`);
  assert.equal(response.headers.get("x-middleware-next"), "1", `${path} must reach its Next route`);
  assert.equal(response.headers.get("location"), null, `${path} must not redirect`);
 }
});
