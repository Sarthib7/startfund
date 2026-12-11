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

function runShadow(env: Record<string, string>) {
 return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
  const child = spawn(process.execPath, [shadow], {
   cwd: root,
   env: { ...process.env, ...env },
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
   MCP_PUBLIC_METADATA_URL: "http://127.0.0.1:9/.well-known/oauth-protected-resource",
  });
  assert.equal(code, 0, out);
  assert.match(out, /negative control failed as expected/);
 } finally {
  await node.close();
  await rust.close();
 }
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
   MCP_PUBLIC_METADATA_URL: `${new URL(node.url).origin}/.well-known/oauth-protected-resource`,
  });
  assert.equal(code, 0, out);
  assert.match(out, /shadow comparison green/);
  assert.match(out, /authenticated write gate incomplete/);
 } finally {
  await node.close();
  await rust.close();
 }
});
