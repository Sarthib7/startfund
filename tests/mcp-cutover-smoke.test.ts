import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const smoke = join(root, "scripts/mcp-cutover-smoke.mjs");

function run(args: string[]) {
 return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
  const child = spawn(process.execPath, [smoke, ...args], {
   cwd: root,
   env: { ...process.env },
   stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("error", reject);
  child.on("close", (code) => resolve({ code, out }));
 });
}

async function listen(handler: (req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse) => void) {
 const server = createServer(handler);
 await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
 const address = server.address();
 assert.ok(address && typeof address === "object");
 return {
  origin: `http://127.0.0.1:${address.port}`,
  close: () => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
 };
}

test("negative control fails a mock that returns HTTP 200 with result.isError", async () => {
 const { code, out } = await run(["--negative"]);
 assert.equal(code, 0, out);
 assert.match(out, /negative control failed as expected/);
});

test("smoke refuses to run without a URL", async () => {
 const { code, out } = await run([]);
 assert.equal(code, 2, out);
 assert.match(out, /--url or MCP_SMOKE_URL is required/);
});

test("metadata is fetched from the target origin and baseline capture writes p95", async () => {
 const hits: string[] = [];
 let origin = "";
 const server = await listen((req, res) => {
  hits.push(`${req.method} ${req.url}`);
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ resource: `${origin}/mcp` }));
   return;
  }
  res.writeHead(401, {
   "content-type": "application/json",
   "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
  });
  res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }));
 });
 origin = server.origin;
 const dir = await mkdtemp(join(tmpdir(), "mcp-smoke-"));
 const baseline = join(dir, "baseline.json");
 try {
  const { code, out } = await run([
   "--url", `${origin}/mcp`,
   "--probe",
   "--baseline-out", baseline,
  ]);
  assert.equal(code, 0, out);
  assert.match(out, /latency initialize:/);
  assert.ok(hits.some((hit) => hit.includes("/.well-known/oauth-protected-resource")));
  assert.ok(!out.includes("startfund.ironvale.llc") || out.includes("baseline"));
  const saved = JSON.parse(await readFile(baseline, "utf8"));
  assert.ok(Number(saved.initialize.p95) > 0);
 } finally {
  await server.close();
  await rm(dir, { recursive: true, force: true });
 }
});
