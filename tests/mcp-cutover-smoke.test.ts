import assert from "node:assert/strict";
import test from "node:test";
import { spawn } from "node:child_process";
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
