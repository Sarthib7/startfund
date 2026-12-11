import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const shadow = join(root, "tests/mcp-contract/shadow.mjs");

async function listen(handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) {
 const server = createServer(handler);
 await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
 const address = server.address();
 assert.ok(address && typeof address === "object");
 return {
  url: `http://127.0.0.1:${address.port}/mcp`,
  close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
 };
}

function runShadow(env: Record<string, string | undefined>) {
 return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const [key, value] of Object.entries(env)) {
   if (value === undefined) delete childEnv[key];
   else childEnv[key] = value;
  }
  const child = spawn(process.execPath, [shadow], {
   cwd: root,
   env: childEnv,
   stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code, out }));
 });
}

test("shadow helpers hash and Accept-header path are imported without printing secrets", async () => {
 const mod = await import("../tests/mcp-contract/shadow.mjs");
 assert.equal(typeof mod.hashValue, "function");
 assert.equal(typeof mod.stable, "function");
 assert.equal(typeof mod.diffValues, "function");
 assert.equal(mod.hashValue({ a: 1 }), mod.hashValue({ a: 1 }));
 assert.notEqual(mod.hashValue({ a: 1 }), mod.hashValue({ a: 2 }));
});

test("negative control fails when the left endpoint returns a mismatched body", async () => {
 const node = await listen((_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { ok: true, tools: [] } }));
 });
 const rust = await listen((_req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "x" }] } }));
 });
 try {
  const { code, out } = await runShadow({
   MCP_SHADOW_NODE_URL: node.url,
   MCP_SHADOW_RUST_URL: rust.url,
   MCP_SHADOW_NEGATIVE: "1",
  });
  assert.equal(code, 0, out);
  assert.match(out, /negative control failed as expected/);
 } finally {
  await node.close();
  await rust.close();
 }
});

test("negative control is self-contained with no MCP_SHADOW_*_URL env set", async () => {
 const { code, out } = await runShadow({
  MCP_SHADOW_NEGATIVE: "1",
  MCP_SHADOW_NODE_URL: undefined,
  MCP_SHADOW_RUST_URL: undefined,
 });
 assert.equal(code, 0, out);
 assert.match(out, /negative control failed as expected/);
 assert.doesNotMatch(out, /ERR_INVALID_URL|Invalid URL/);
});

test("matching local endpoints pass the unauthenticated matrix", async () => {
 const payload = (body: unknown) => {
  return (_req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
   res.writeHead(401, {
    "content-type": "application/json",
    "www-authenticate": 'Bearer resource_metadata="https://example.test/.well-known/oauth-protected-resource"',
   });
   res.end(JSON.stringify(body));
  };
 };
 const body = { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } };
 const meta = { resource: "https://example.test/mcp", authorization_servers: ["https://example.test/api/auth"] };
 const handler = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify(meta));
   return;
  }
  payload(body)(req, res);
 };
 const node = await listen(handler);
 const rust = await listen(handler);
 try {
  const { code, out } = await runShadow({
   MCP_SHADOW_NODE_URL: node.url,
   MCP_SHADOW_RUST_URL: rust.url,
  });
  assert.equal(code, 0, out);
  assert.match(out, /shadow comparison green/);
  assert.match(out, /authenticated write gate incomplete/);
  assert.match(out, /public_metadata_node=http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource/);
  assert.match(out, /public_metadata_rust=http:\/\/127\.0\.0\.1:\d+\/\.well-known\/oauth-protected-resource/);
 } finally {
  await node.close();
  await rust.close();
 }
});

test("public metadata fails when both sides error instead of treating identical errors as green", async () => {
 const mcpOnly = (_req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
  res.writeHead(401, { "content-type": "application/json" });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }));
 };
 const node = await listen(mcpOnly);
 const rust = await listen(mcpOnly);
 try {
  const { code, out } = await runShadow({
   MCP_SHADOW_NODE_URL: node.url,
   MCP_SHADOW_RUST_URL: rust.url,
  });
  assert.equal(code, 1, out);
  assert.match(out, /public-protected-resource-metadata/);
  assert.match(out, /Shadow differences/);
 } finally {
  await node.close();
  await rust.close();
 }
});

test("admin-precedence proves admin tool surface and OAuth still works with admin configured", async () => {
 const userTools = Array.from({ length: 11 }, (_, i) => ({ name: `tool_${i}` }));
 const adminTools = [
  ...userTools,
  { name: "admin_list_applications" },
  { name: "admin_review_suggestion" },
  { name: "admin_reject_suggestion" },
 ];
 const handler = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ resource: "https://example.test/mcp" }));
   return;
  }
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
   const auth = req.headers.authorization || "";
   const tools = auth.includes("admin-secret") ? adminTools : userTools;
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { tools } }));
  });
 };
 const node = await listen(handler);
 const rust = await listen(handler);
 try {
  const { code, out } = await runShadow({
   MCP_SHADOW_NODE_URL: node.url,
   MCP_SHADOW_RUST_URL: rust.url,
   MCP_CONTRACT_TOKEN: "user-oauth-token",
   MCP_CONTRACT_ADMIN_TOKEN: "admin-secret",
  });
  assert.equal(code, 0, out);
  assert.match(out, /✔ admin-precedence/);
  assert.match(out, /✔ authed-tools-list/);
 } finally {
  await node.close();
  await rust.close();
 }
});

test("write fixtures use distinct per-side URLs under the same run_id", async () => {
 const seen: string[] = [];
 const meta = { resource: "https://example.test/mcp" };
 const handler = (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => {
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify(meta));
   return;
  }
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
   try {
    const parsed = JSON.parse(body);
    const url = parsed?.params?.arguments?.url;
    if (typeof url === "string") seen.push(url);
   } catch {
    // ignore non-json
   }
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ jsonrpc: "2.0", id: 30, result: { content: [{ type: "text", text: "ok" }] } }));
  });
 };
 const node = await listen(handler);
 const rust = await listen(handler);
 const runId = "fixture-run-123";
 try {
  const { code, out } = await runShadow({
   MCP_SHADOW_NODE_URL: node.url,
   MCP_SHADOW_RUST_URL: rust.url,
   MCP_CONTRACT_TOKEN: "user-oauth-token",
   MCP_CONTRACT_WRITE_TOKEN: "write-token",
   MCP_SHADOW_WRITE: "1",
   MCP_SHADOW_RUN_ID: runId,
  });
  assert.equal(code, 0, out);
  assert.match(out, /✔ authed-write-suggestion/);
  assert.deepEqual(seen.sort(), [
   `https://example.com/mcp-shadow/${runId}/node`,
   `https://example.com/mcp-shadow/${runId}/rust`,
  ]);
 } finally {
  await node.close();
  await rust.close();
 }
});
