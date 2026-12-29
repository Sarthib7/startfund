import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as skillCanonical } from "../app/SKILL.md/route";
import { GET as skillPlural } from "../app/SKILLS.md/route";
import { GET as aiCatalog } from "../app/.well-known/ai-catalog.json/route";
import { GET as skillsIndex } from "../app/.well-known/agent-skills/index.json/route";
import { GET as apiCatalog } from "../app/.well-known/api-catalog/route";
import { GET as serverCard } from "../app/.well-known/mcp/server-card.json/route";
import * as discovery from "../app/.well-known/_lib/discovery";
import { skillMarkdown } from "../app/.well-known/_lib/skill";
import { GET as gatewayGet, POST as gatewayPost } from "../app/mcp/route";

// The auth instance and the database open lazily, so setting these before the
// first accountAuth() call is enough. The issuer matches production.
process.env.RADAR_DB_PATH = ":memory:";
process.env.BETTER_AUTH_SECRET = "test-only-public-entry-secret-with-32-bytes";
process.env.BETTER_AUTH_URL = "https://startfund.app/api/auth";
process.env.MCP_RESOURCE_URL = discovery.mcpEndpoint;

const shared = globalThis as typeof globalThis & { AsyncLocalStorage?: typeof AsyncLocalStorage };
shared.AsyncLocalStorage ??= AsyncLocalStorage;

const { default: proxy } = await import("../proxy");

const upstream = "https://upstream.test/mcp";
process.env.MCP_UPSTREAM_URL = upstream;
const metadataUrl = `${discovery.origin}/.well-known/oauth-protected-resource`;
const challenge = `Bearer resource_metadata="${metadataUrl}"`;
const unauthorized = () =>
 new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }), {
  status: 401,
  headers: { "content-type": "application/json", "www-authenticate": challenge },
 });

type Captured = { url: string; init: RequestInit | undefined };
async function withFetch<T>(impl: () => Response | never, run: () => Promise<T>): Promise<T> {
 const original = globalThis.fetch;
 globalThis.fetch = (async () => impl()) as typeof fetch;
 try {
  return await run();
 } finally {
  globalThis.fetch = original;
 }
}
// A mocked fetch that records the URL and init, then answers with `reply`.
function recordingFetch(captured: Captured[], reply: () => Response) {
 const original = globalThis.fetch;
 globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  captured.push({ url: String(input), init });
  return reply();
 }) as typeof fetch;
 return () => {
  globalThis.fetch = original;
 };
}

test("the gateway forwards method, body and auth headers and passes a 401 challenge through", async () => {
 const captured: Captured[] = [];
 const restore = recordingFetch(captured, unauthorized);
 const body = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}';
 try {
  const response = await gatewayPost(
   new Request(`${discovery.origin}/mcp`, {
    method: "POST",
    headers: {
     authorization: "Bearer test-token",
     "content-type": "application/json",
     accept: "application/json, text/event-stream",
     origin: discovery.origin,
     "mcp-protocol-version": "2025-11-25",
     "mcp-session-id": "session-1",
     "x-forwarded-host": "evil.example.test",
     cookie: "startfund-beta=not-forwarded",
     "x-not-forwarded": "1",
    },
    body,
   }),
  );

  assert.equal(captured.length, 1, "the gateway must make exactly one upstream call");
  const [{ url, init }] = captured;
  assert.equal(url, upstream);
  assert.equal(init?.method, "POST");
  const sent = new Headers(init?.headers);
  assert.equal(sent.get("authorization"), "Bearer test-token");
  assert.equal(sent.get("content-type"), "application/json");
  assert.equal(sent.get("accept"), "application/json, text/event-stream");
  assert.equal(sent.get("origin"), discovery.origin);
  assert.equal(sent.get("mcp-protocol-version"), "2025-11-25");
  assert.equal(sent.get("mcp-session-id"), "session-1");
  assert.equal(sent.get("cookie"), null, "the beta cookie must stay at the gateway");
  assert.equal(sent.get("x-not-forwarded"), null);
  // The upstream builds its RFC 9728 challenge from this origin.
  assert.equal(sent.get("x-forwarded-host"), "startfund.app");
  assert.equal(sent.get("x-forwarded-proto"), "https");
  assert.ok(init?.body, "the request body must be forwarded");
  assert.equal(await new Response(init.body as BodyInit).text(), body);

  assert.equal(response.status, 401);
  assert.equal(response.headers.get("www-authenticate"), challenge, "the challenge must be unchanged");
  assert.equal(response.headers.get("content-type"), "application/json");
  assert.equal(response.headers.get("x-startfund-via"), "gateway");
  assert.deepEqual(await response.json(), { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } });
 } finally {
  restore();
 }
});

test("the gateway sends only the configured gateway trust secret", async () => {
 const secret = "test-gateway-secret-32bytes";
 process.env.MCP_GATEWAY_SECRET = secret;
 const captured: Captured[] = [];
 const restore = recordingFetch(captured, unauthorized);
 try {
  await gatewayPost(
   new Request(`${discovery.origin}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-startfund-gateway": "client-supplied" },
    body: "{}",
   }),
  );
  assert.equal(new Headers(captured[0].init?.headers).get("x-startfund-gateway"), secret);
 } finally {
  restore();
  delete process.env.MCP_GATEWAY_SECRET;
 }

 const withoutSecret: Captured[] = [];
 const restoreSecond = recordingFetch(withoutSecret, unauthorized);
 try {
  await gatewayPost(
   new Request(`${discovery.origin}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-startfund-gateway": "client-supplied" },
    body: "{}",
   }),
  );
  assert.equal(new Headers(withoutSecret[0].init?.headers).get("x-startfund-gateway"), null);
 } finally {
  restoreSecond();
 }
});

test("the gateway forwards GET without a body and returns the upstream method rejection", async () => {
 const captured: Captured[] = [];
 const restore = recordingFetch(captured, () =>
  new Response('{"error":"Method not allowed"}', { status: 405, headers: { allow: "POST", "content-type": "application/json" } }),
 );
 try {
  const response = await gatewayGet(new Request(`${discovery.origin}/mcp`, { method: "GET", headers: { accept: "application/json" } }));
  assert.equal(captured.length, 1);
  assert.equal(captured[0].url, upstream);
  assert.equal(captured[0].init?.method, "GET");
  assert.equal(captured[0].init?.body, undefined, "GET must not send a body");
  assert.equal(response.status, 405);
  assert.equal(response.headers.get("allow"), "POST");
  assert.equal(response.headers.get("x-startfund-via"), "gateway");
 } finally {
  restore();
 }
});

test("an unreachable upstream answers 503 with Retry-After and a JSON-RPC error", async () => {
 const response = await withFetch(
  () => {
   throw new TypeError("fetch failed");
  },
  () => gatewayPost(new Request(`${discovery.origin}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })),
 );
 assert.equal(response.status, 503);
 assert.equal(response.headers.get("retry-after"), "5");
 assert.equal(response.headers.get("x-startfund-via"), "gateway");
 const body = await response.json();
 assert.equal(body.jsonrpc, "2.0");
 assert.equal(body.error.code, -32000);
 assert.equal(typeof body.error.message, "string");
 assert.equal(JSON.stringify(body).includes("at "), false, "no stack trace in the error body");
});

test("both root skill URLs serve byte-identical markdown and the index digest still matches", async () => {
 const canonical = await skillCanonical();
 const plural = await skillPlural();
 for (const [path, response] of [["/SKILL.md", canonical], ["/SKILLS.md", plural]] as const) {
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("content-type"), "text/markdown; charset=utf-8", path);
  assert.equal(response.headers.get("cache-control"), "public, max-age=300", path);
 }
 const canonicalBytes = new Uint8Array(await canonical.arrayBuffer());
 const pluralBytes = new Uint8Array(await plural.arrayBuffer());
 assert.deepEqual(pluralBytes, canonicalBytes, "/SKILLS.md must serve the /SKILL.md bytes");
 assert.equal(Buffer.from(canonicalBytes).toString("utf8"), skillMarkdown);
 assert.equal(canonicalBytes.length, Buffer.byteLength(skillMarkdown, "utf8"));

 const [skill] = (await (await skillsIndex()).json()).skills;
 assert.equal(skill.url, discovery.skillUrl);
 assert.equal(skill.digest, `sha256:${createHash("sha256").update(canonicalBytes).digest("hex")}`);
 assert.equal(skill.digest, `sha256:${createHash("sha256").update(skillMarkdown, "utf8").digest("hex")}`);
});

test("published discovery puts the MCP endpoint and the guide on the app origin", async () => {
 assert.equal(discovery.origin, "https://startfund.app");
 assert.equal(discovery.mcpEndpoint, discovery.mcpCanonicalResource);
 assert.equal(discovery.mcpEndpoint, "https://startfund.app/mcp");
 assert.equal(discovery.guideUrl, `${discovery.origin}/SKILL.md`);
 assert.equal(discovery.guideUrl, "https://startfund.app/SKILL.md");
 for (const url of [discovery.guideUrl, discovery.skillUrl]) {
  assert.equal(new URL(url).origin, discovery.origin, url);
 }
 for (const url of [discovery.mcpEndpoint, discovery.guideUrl, discovery.skillUrl]) {
  assert.equal(url.includes("railway.app"), false, `${url} must not name the internal host`);
 }
 // Health stays internal. Only the public path moves.
 assert.equal(discovery.mcpHealthUrl, "https://mcp-production-e2dfd411.up.railway.app/health");

 const card = await (await serverCard()).json();
 assert.deepEqual(
  card.remotes.map((remote: { url: string }) => remote.url),
  [discovery.mcpEndpoint],
  "the server card must advertise the public endpoint",
 );
 const catalog = await (await apiCatalog()).json();
 assert.equal(catalog.linkset[0].anchor, discovery.mcpEndpoint);
 assert.deepEqual(catalog.linkset[0]["service-doc"], [{ href: discovery.guideUrl, type: "text/markdown" }]);
 const ai = await (await aiCatalog()).json();
 assert.equal(ai.host.documentationUrl, discovery.guideUrl);
 assert.ok(ai.entries.some((entry: { url: string }) => entry.url === discovery.guideUrl), "the AI catalog must list the root skill");
});

test("proxy redirects /docs to the public skill guide without a login gate", async () => {
 for (const path of ["/docs", "/docs/", "/docs/mcp"]) {
  const response = await proxy(new NextRequest(`${discovery.origin}${path}`));
  assert.equal(response.status, 308, path);
  assert.equal(new URL(response.headers.get("location")!, discovery.origin).pathname, "/SKILL.md", path);
 }
});

test("proxy lets /mcp, the subdomain /v1, and both skill paths through and still gates /app", async () => {
 for (const path of ["/mcp", "/SKILL.md", "/SKILLS.md"]) {
  const response = await proxy(new NextRequest(`${discovery.origin}${path}`));
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("x-middleware-next"), "1", `${path} must reach its route`);
  assert.equal(response.headers.get("location"), null, `${path} must not redirect`);
 }
 const v1 = await proxy(new NextRequest("https://mcp.startfund.app/v1", { method: "POST" }));
 assert.equal(v1.headers.get("x-middleware-rewrite"), "https://mcp.startfund.app/mcp", "the subdomain /v1 serves the gateway without naming mcp twice");
 const v1AppHost = await proxy(new NextRequest("https://startfund.app/v1", { method: "POST" }));
 assert.equal(v1AppHost.status, 307, "/v1 on the app host is not rewritten; it stays default-denied behind the beta login redirect");
 const v1Search = await proxy(new NextRequest("https://api.startfund.app/v1/search", { method: "POST" }));
 assert.equal(v1Search.headers.get("x-middleware-rewrite"), "https://api.startfund.app/api/v1/search", "the api subdomain /v1 maps onto the app's /api/v1 routes");
 assert.equal(v1Search.headers.get("location"), null, "the api subdomain is not behind the beta login redirect");
 const app = await proxy(new NextRequest(`${discovery.origin}/app`));
 assert.equal(app.status, 307);
 const login = new URL(app.headers.get("location")!);
 assert.equal(login.pathname, "/login");
 assert.equal(login.searchParams.get("next"), "/app");
});

test("proxy bypasses /mcp and /mcp/ without a nonce, nonces the rest of the subtree, and keeps /pricing public", async () => {
 const scriptNonce = (csp: string, label: string) => {
  const directive = csp
   .split(";")
   .map((part) => part.trim())
   .find((part) => part.startsWith("script-src"));
  assert.ok(directive, `${label} must carry a script-src directive`);
  assert.equal(directive.includes("'unsafe-inline'"), false, `${label} script-src must not allow inline scripts`);
  assert.equal(directive.includes("'strict-dynamic'"), true, `${label} script-src must rely on strict-dynamic`);
  const match = /'nonce-([^']+)'/.exec(directive);
  assert.ok(match, `${label} script-src must carry a nonce`);
  return match[1];
 };

 for (const path of ["/mcp/x", "/mcp/server-card"]) {
  const response = await proxy(new NextRequest(`${discovery.origin}${path}`));
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("x-middleware-next"), "1", `${path} must reach Next`);
  assert.equal(response.headers.get("location"), null, `${path} must not redirect`);
  const nonce = scriptNonce(response.headers.get("content-security-policy") ?? "", path);
  assert.equal(response.headers.get("x-middleware-request-x-nonce"), nonce, `${path} must forward its nonce`);
  const overridden = (response.headers.get("x-middleware-override-headers") ?? "")
   .split(",")
   .map((header) => header.trim());
  assert.ok(overridden.includes("x-nonce"), `${path} must override x-nonce`);
 }

 for (const path of ["/mcp", "/mcp/"]) {
  const response = await proxy(new NextRequest(`${discovery.origin}${path}`));
  assert.equal(response.status, 200, path);
  assert.equal(response.headers.get("x-middleware-next"), "1", `${path} must reach Next`);
  assert.equal(response.headers.get("location"), null, `${path} must not redirect`);
  assert.equal(response.headers.get("content-security-policy"), null, `${path} must not receive a nonce CSP`);
  assert.equal(response.headers.get("x-middleware-request-x-nonce"), null, `${path} must not receive a nonce`);
 }

 const pricing = await proxy(new NextRequest(`${discovery.origin}/pricing`));
 assert.equal(pricing.status, 200);
 assert.equal(pricing.headers.get("location"), null);
 assert.ok(pricing.headers.get("content-security-policy"));
 const gatedApp = await proxy(new NextRequest(`${discovery.origin}/app`));
 assert.equal(gatedApp.status, 307);
 assert.equal(new URL(gatedApp.headers.get("location")!).pathname, "/login");
});

test("proxy challenges unauthenticated v1 API callers with Bearer", async () => {
 const v1 = await proxy(new NextRequest(`${discovery.origin}/api/v1/search`));
 assert.equal(v1.status, 401);
 assert.equal(v1.headers.get("cache-control"), "no-store");
 assert.equal(v1.headers.get("www-authenticate"), "Bearer");

 const other = await proxy(new NextRequest(`${discovery.origin}/api/radar`));
 assert.equal(other.status, 401);
 assert.equal(other.headers.get("www-authenticate"), null);
});

test("api.startfund.app/v1/search is rewritten for POST and is not login gated", async () => {
 const response = await proxy(new NextRequest("https://api.startfund.app/v1/search", { method: "POST" }));
 assert.equal(response.status, 200);
 assert.equal(response.headers.get("x-middleware-rewrite"), "https://api.startfund.app/api/v1/search");
 assert.equal(response.headers.get("location"), null, "the api subdomain /v1 must not redirect to the login page");

 const appHost = await proxy(new NextRequest("https://startfund.app/v1/search", { method: "POST" }));
 assert.equal(appHost.status, 307, "/v1/search on the app host stays behind the beta login redirect");
 assert.equal(new URL(appHost.headers.get("location")!).pathname, "/login");
});
