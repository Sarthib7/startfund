import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const smoke = join(root, "scripts/mcp-cutover-smoke.mjs");

function run(args: string[], env: Record<string, string | undefined> = {}) {
 return new Promise<{ code: number | null; out: string }>((resolve, reject) => {
  const childEnv = { ...process.env } as Record<string, string | undefined>;
  for (const [key, value] of Object.entries(env)) {
   if (value === undefined) delete childEnv[key];
   else childEnv[key] = value;
  }
  const child = spawn(process.execPath, [smoke, ...args], {
   cwd: root,
   env: childEnv as NodeJS.ProcessEnv,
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
  assert.match(out, /samples=20/);
  assert.ok(hits.some((hit) => hit.includes("/.well-known/oauth-protected-resource")));
  assert.ok(!out.includes("startfund.ironvale.llc") || out.includes("baseline"));
  const saved = JSON.parse(await readFile(baseline, "utf8"));
  assert.ok(Number(saved.initialize.p95) > 0);
  assert.equal(saved.initialize.samples, 20);
 } finally {
  await server.close();
  await rm(dir, { recursive: true, force: true });
 }
});

test("missing or invalid --baseline-in exits 1 with a clear message", async () => {
 const missing = await run([
  "--url", "http://127.0.0.1:9/mcp",
  "--baseline-in", "/tmp/mcp-baseline-does-not-exist-xyz.json",
 ]);
 assert.equal(missing.code, 1, missing.out);
 assert.match(missing.out, /invalid --baseline-in/);
 assert.doesNotMatch(missing.out, /ENOENT|at async|TypeError/);

 const dir = await mkdtemp(join(tmpdir(), "mcp-smoke-bad-"));
 const bad = join(dir, "bad.json");
 try {
  await writeFile(bad, JSON.stringify({ initialize: { p95: 0 } }) + "\n");
  const invalid = await run(["--url", "http://127.0.0.1:9/mcp", "--baseline-in", bad]);
  assert.equal(invalid.code, 1, invalid.out);
  assert.match(invalid.out, /invalid --baseline-in/);
  assert.match(invalid.out, /positive number/);
 } finally {
  await rm(dir, { recursive: true, force: true });
 }
});

test("latency breach alone exits 3 for consecutive watch-loop counting", async () => {
 let origin = "";
 const server = await listen((req, res) => {
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ resource: `${origin}/mcp` }));
   return;
  }
  // Delay enough that p95 exceeds a tiny baseline.
  setTimeout(() => {
   res.writeHead(401, {
    "content-type": "application/json",
    "www-authenticate": `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
   });
   res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }));
  }, 25);
 });
 origin = server.origin;
 const dir = await mkdtemp(join(tmpdir(), "mcp-smoke-lat-"));
 const baseline = join(dir, "baseline.json");
 try {
  await writeFile(
   baseline,
   JSON.stringify({ capturedAt: new Date().toISOString(), initialize: { p95: 0.01, mean: 0.01, samples: 20, failures: 0 } }) + "\n",
  );
  const { code, out } = await run([
   "--url", `${origin}/mcp`,
   "--probe",
   "--baseline-in", baseline,
  ]);
  assert.equal(code, 3, out);
  assert.match(out, /latency-vs-baseline/);
  assert.match(out, /latency_breach=1/);
 } finally {
  await server.close();
  await rm(dir, { recursive: true, force: true });
 }
});

test("runbook keeps env rm non-fatal and consecutive latency watch loop", async () => {
 const text = await readFile(join(root, "docs/mcp-cutover-runbook.md"), "utf8");
 assert.match(text, /vercel env rm MCP_UPSTREAM_URL production --yes \|\| true/);
 assert.match(text, /vercel env rm MCP_UPSTREAM_URL preview --yes \|\| true/);
 assert.match(text, /--probe \\\s*\n\s*--baseline-in/);
 assert.match(text, /consecutive_latency/);
 assert.match(text, /code" -eq 3/);
 assert.doesNotMatch(text, /vercel env rm MCP_UPSTREAM_URL production --yes \\\n&&/);
});

const NO_CREDS = {
 MCP_CONTRACT_TOKEN: undefined,
 MCP_CUTOVER_WRITE_TOKEN: undefined,
 MCP_CONTRACT_WRITE_TOKEN: undefined,
 MCP_CONTRACT_ADMIN_TOKEN: undefined,
 MCP_SHADOW_WRITE: undefined,
 MCP_CUTOVER_STRICT: undefined,
};

async function listenChallenge(www: (origin: string) => string | null) {
 let origin = "";
 const server = await listen((req, res) => {
  if (req.url?.includes("oauth-protected-resource")) {
   res.writeHead(200, { "content-type": "application/json" });
   res.end(JSON.stringify({ resource: `${origin}/mcp` }));
   return;
  }
  const headers: Record<string, string> = { "content-type": "application/json" };
  const challenge = www(origin);
  if (challenge !== null) headers["www-authenticate"] = challenge;
  res.writeHead(401, headers);
  res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }));
 });
 origin = server.origin;
 return server;
}

const GOOD_CHALLENGE = (origin: string) => `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource"`;

test("401 without resource_metadata in WWW-Authenticate fails the challenge check", async () => {
 const server = await listenChallenge(() => "Bearer");
 try {
  const { code, out } = await run(["--url", `${server.origin}/mcp`], NO_CREDS);
  assert.equal(code, 1, out);
  assert.match(out, /✖ unauth-initialize-challenge \(challenge_missing_resource_metadata\)/);
 } finally {
  await server.close();
 }
});

test("401 challenge whose resource_metadata points at another origin fails", async () => {
 const server = await listenChallenge(() => `Bearer resource_metadata="https://attacker.example/.well-known/oauth-protected-resource"`);
 try {
  const { code, out } = await run(["--url", `${server.origin}/mcp`], NO_CREDS);
  assert.equal(code, 1, out);
  assert.match(out, /✖ unauth-initialize-challenge \(challenge_resource_metadata_not_target_origin\)/);
 } finally {
  await server.close();
 }
});

test("well-formed Bearer resource_metadata challenge passes the challenge check", async () => {
 const server = await listenChallenge(GOOD_CHALLENGE);
 try {
  const { code, out } = await run(["--url", `${server.origin}/mcp`], NO_CREDS);
  assert.equal(code, 0, out);
  assert.match(out, /✔ unauth-initialize-challenge/);
 } finally {
  await server.close();
 }
});

test("--require-all exits non-zero when required checks would be skipped", async () => {
 const server = await listenChallenge(GOOD_CHALLENGE);
 try {
  const { code, out } = await run(["--url", `${server.origin}/mcp`, "--require-all"], NO_CREDS);
  assert.equal(code, 1, out);
  assert.match(out, /skipped required check: oauth-user-checks \(MCP_CONTRACT_TOKEN unset\)/);
  assert.match(out, /skipped required check: write-suggest-opportunity/);
  assert.match(out, /skipped required check: admin-checks \(MCP_CONTRACT_ADMIN_TOKEN unset\)/);
 } finally {
  await server.close();
 }
});

test("MCP_CUTOVER_STRICT=1 enables strict mode without the flag", async () => {
 const server = await listenChallenge(GOOD_CHALLENGE);
 try {
  const { code, out } = await run(["--url", `${server.origin}/mcp`], { ...NO_CREDS, MCP_CUTOVER_STRICT: "1" });
  assert.equal(code, 1, out);
  assert.match(out, /skipped required check: oauth-user-checks/);
 } finally {
  await server.close();
 }
});
