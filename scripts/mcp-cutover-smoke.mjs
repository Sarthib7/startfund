#!/usr/bin/env node
// Smoke and probe script for the MCP cutover.
// Usage:
//   node scripts/mcp-cutover-smoke.mjs --url https://startfund.ironvale.llc/mcp
//   node scripts/mcp-cutover-smoke.mjs --url <url> --probe --baseline-in .radar/mcp-node-baseline.json
//   node scripts/mcp-cutover-smoke.mjs --url <url> --baseline-out .radar/mcp-node-baseline.json
//   node scripts/mcp-cutover-smoke.mjs --url <url> --write   # requires MCP_SHADOW_WRITE=1
//   node scripts/mcp-cutover-smoke.mjs --negative
//   node scripts/mcp-cutover-smoke.mjs --url <url> --require-all   # strict: skipped required checks fail the run
//
// Exit codes: 0 ok, 1 hard failure / bad --baseline-in, 3 latency breach (needs 2 consecutive in watch loop)
//
// Env (never printed):
//   MCP_CONTRACT_TOKEN, MCP_CONTRACT_WRITE_TOKEN / MCP_CUTOVER_WRITE_TOKEN,
//   MCP_CONTRACT_ADMIN_TOKEN, MCP_SHADOW_RUN_ID, MCP_SHADOW_WRITE=1,
//   MCP_CUTOVER_STRICT=1 (same as --require-all: checks skipped for missing credentials fail the run)

import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { execSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";

const ACCEPT = "application/json, text/event-stream";

function arg(name, fallback) {
  const index = process.argv.indexOf(name);
  if (index === -1) return fallback;
  return process.argv[index + 1] ?? fallback;
}

function flag(name) {
  return process.argv.includes(name);
}

function hash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

function percentile(samples, p) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function mean(samples) {
  if (!samples.length) return null;
  return samples.reduce((a, b) => a + b, 0) / samples.length;
}

function formatLatency(sample) {
  return `mean=${sample.mean?.toFixed?.(1) ?? "n/a"}ms p95=${sample.p95?.toFixed?.(1) ?? "n/a"}ms failures=${sample.failures}`;
}

async function rpc(url, message, token) {
  const headers = { "content-type": "application/json", accept: ACCEPT };
  if (token) headers.authorization = `Bearer ${token}`;
  const started = performance.now();
  const response = await fetch(url, {
    method: "POST",
    headers,
    body: JSON.stringify(message),
  });
  const text = await response.text();
  const ms = performance.now() - started;
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, body, ms, headers: Object.fromEntries(response.headers) };
}

function rpcFailed(result) {
  if (result.status >= 500) return `http_${result.status}`;
  if (result.body && typeof result.body === "object") {
    if (result.body.error) return `jsonrpc_${result.body.error.code ?? "error"}`;
    if (result.body.result?.isError) return "tool_isError";
  }
  return null;
}

/**
 * Validate the WWW-Authenticate challenge on a 401 initialize response.
 * Well-formed = `Bearer` scheme carrying resource_metadata="<expectedOrigin>/.well-known/oauth-protected-resource".
 * Returns null when well-formed, else a short failure reason.
 */
function challengeFailureReason(wwwAuthenticate, expectedOrigin) {
  const value = typeof wwwAuthenticate === "string" ? wwwAuthenticate.trim() : "";
  if (!value) return "missing_www_authenticate";
  if (!/^Bearer([ \t]|$)/i.test(value)) return "scheme_not_bearer";
  const match = value.match(/resource_metadata="([^"]*)"/i);
  if (!match) return "missing_resource_metadata";
  let metadata;
  try {
    metadata = new URL(match[1]);
  } catch {
    return "invalid_resource_metadata_url";
  }
  if (metadata.origin !== expectedOrigin || metadata.pathname !== "/.well-known/oauth-protected-resource") {
    return "resource_metadata_not_target_origin";
  }
  return null;
}

/**
 * In strict mode (--require-all / MCP_CUTOVER_STRICT=1) a check that would be
 * skipped for missing credentials becomes a hard failure instead of a silent pass.
 */
function skipRequiredCheck(results, strict, name, reason) {
  if (!strict) return;
  const failure = `skipped required check: ${name} (${reason})`;
  console.log(`✖ ${failure}`);
  results.push({ name, ok: false, failure });
}

async function check(name, fn) {
  try {
    const result = await fn();
    const failure = result.failure ?? null;
    console.log(`${failure ? "✖" : "✔"} ${name}${failure ? ` (${failure})` : ""}${result.hash ? ` hash=${result.hash}` : ""}${result.ms != null ? ` ${Math.round(result.ms)}ms` : ""}`);
    return { name, ok: !failure, failure, hash: result.hash, ms: result.ms };
  } catch (error) {
    console.log(`✖ ${name} (${String(error?.message ?? error)})`);
    return { name, ok: false, failure: String(error?.message ?? error) };
  }
}

async function latency(url, message, token, label, { warmups = 3, samples: count = 20 } = {}) {
  for (let i = 0; i < warmups; i += 1) await rpc(url, message, token);
  const samples = [];
  let failures = 0;
  for (let i = 0; i < count; i += 1) {
    const result = await rpc(url, message, token);
    if (label === "initialize" && !token && result.status === 401) {
      samples.push(result.ms);
      continue;
    }
    if (rpcFailed(result) || result.status >= 400) failures += 1;
    else samples.push(result.ms);
  }
  return {
    label,
    samples: samples.length,
    failures,
    mean: mean(samples),
    p95: percentile(samples, 95),
  };
}

async function startNegativeMock() {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        result: { isError: true, content: [{ type: "text", text: "negative" }] },
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function loadBaseline(path) {
  let raw;
  try {
    raw = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    const reason = error?.code === "ENOENT" ? "file not found" : String(error?.message ?? error);
    throw new Error(`invalid --baseline-in ${path}: ${reason}`);
  }
  const p95 = Number(raw?.initialize?.p95);
  if (!Number.isFinite(p95) || p95 <= 0) {
    throw new Error(`invalid --baseline-in ${path}: initialize.p95 must be a positive number`);
  }
  return { path, initializeP95: p95, capturedAt: raw.capturedAt ?? null };
}

async function saveBaseline(path, initLatency) {
  await mkdir(dirname(path), { recursive: true });
  const payload = {
    capturedAt: new Date().toISOString(),
    initialize: { mean: initLatency.mean, p95: initLatency.p95, samples: initLatency.samples, failures: initLatency.failures },
  };
  await writeFile(path, JSON.stringify(payload, null, 2) + "\n");
  console.log(`baseline_out=${path} initialize_p95=${initLatency.p95?.toFixed?.(1) ?? "n/a"}`);
}

/** Exit 3 = latency breach for this round (watch loop requires two consecutive). */
export const EXIT_LATENCY_BREACH = 3;

async function run(url, { probe = false, allowWrite = false, requireAll = false, baselineOut, baselineIn } = {}) {
  const strict = requireAll || process.env.MCP_CUTOVER_STRICT === "1";
  const userToken = process.env.MCP_CONTRACT_TOKEN;
  const writeToken = process.env.MCP_CUTOVER_WRITE_TOKEN || process.env.MCP_CONTRACT_WRITE_TOKEN;
  const adminToken = process.env.MCP_CONTRACT_ADMIN_TOKEN;
  const runId = process.env.MCP_SHADOW_RUN_ID || randomUUID();
  const gitSha = (() => {
    try {
      return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
    } catch {
      return "unknown";
    }
  })();
  const startedAt = new Date().toISOString();
  let baseline = null;
  if (baselineIn) {
    try {
      baseline = await loadBaseline(baselineIn);
    } catch (error) {
      console.error(String(error?.message ?? error));
      return 1;
    }
  }

  console.log(`url=${url}`);
  console.log(`git=${gitSha}`);
  console.log(`started=${startedAt}`);
  console.log(`probe=${probe ? "on" : "off"}`);
  console.log(`strict=${strict ? "on" : "off"}`);
  console.log(`run_id=${runId}`);
  if (baseline) console.log(`baseline_in=${baseline.path} initialize_p95=${baseline.initializeP95.toFixed(1)}`);

  const initMsg = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "cutover-smoke", version: "0" },
    },
  };

  const results = [];
  results.push(
    await check("unauth-initialize-challenge", async () => {
      const result = await rpc(url, initMsg);
      if (result.status !== 401) return { failure: `expected_401_got_${result.status}`, ms: result.ms };
      const www = result.headers["www-authenticate"];
      const challengeFailure = challengeFailureReason(www, new URL(url).origin);
      if (challengeFailure) return { failure: `challenge_${challengeFailure}`, ms: result.ms };
      return { hash: hash({ status: result.status, www }), ms: result.ms };
    }),
  );

  results.push(
    await check("protected-resource-metadata", async () => {
      // Always derive metadata from the target origin so Railway direct checks
      // do not silently validate the public gateway instead.
      const origin = new URL(url).origin;
      const response = await fetch(`${origin}/.well-known/oauth-protected-resource`, { redirect: "manual" });
      const body = await response.json().catch(() => null);
      if (!response.ok) return { failure: `http_${response.status}` };
      return { hash: hash(body) };
    }),
  );

  if (userToken) {
    results.push(
      await check("oauth-initialize", async () => {
        const result = await rpc(url, initMsg, userToken);
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        return { failure, hash: failure ? undefined : hash(result.body?.result ?? result.body), ms: result.ms };
      }),
    );
    results.push(
      await check("oauth-tools-list", async () => {
        const result = await rpc(url, { jsonrpc: "2.0", id: 2, method: "tools/list" }, userToken);
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        const tools = result.body?.result?.tools?.map((tool) => tool.name) ?? [];
        if (!failure && tools.length !== 13) return { failure: `tool_count_${tools.length}`, ms: result.ms };
        return { failure, hash: hash(tools), ms: result.ms };
      }),
    );
    results.push(
      await check("oauth-get-account-state", async () => {
        const result = await rpc(
          url,
          { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "get_account_state", arguments: {} } },
          userToken,
        );
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        return { failure, hash: failure ? undefined : hash(result.body?.result ?? result.body), ms: result.ms };
      }),
    );
  } else {
    console.log("· oauth user checks skipped (MCP_CONTRACT_TOKEN unset)");
    skipRequiredCheck(results, strict, "oauth-user-checks", "MCP_CONTRACT_TOKEN unset");
  }

  if (allowWrite && writeToken && process.env.MCP_SHADOW_WRITE === "1") {
    results.push(
      await check("write-suggest-opportunity", async () => {
        const result = await rpc(
          url,
          {
            jsonrpc: "2.0",
            id: 4,
            method: "tools/call",
            params: {
              name: "suggest_opportunity",
              arguments: {
                type: "Other",
                name: `MCP shadow test ${runId}`,
                url: `https://example.com/mcp-shadow/${runId}`,
                region: "Global",
                deadline: "",
                amount: null,
                currency: "USD",
                description: "Automated MCP cutover parity fixture. Reject after comparison.",
                email: "",
              },
            },
          },
          writeToken,
        );
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        return { failure, hash: failure ? undefined : hash(result.body?.result ?? result.body), ms: result.ms };
      }),
    );
    console.log(`cleanup: reject pending suggestions for run_id=${runId} (docs/mcp-shadow-cleanup.md)`);
  } else if (allowWrite) {
    console.log("· write check skipped (needs MCP_SHADOW_WRITE=1 and a write token)");
    skipRequiredCheck(results, strict, "write-suggest-opportunity", "needs MCP_SHADOW_WRITE=1 and a write token");
  } else {
    console.log("· write check skipped (pass --write with MCP_SHADOW_WRITE=1 for the optional write gate)");
    skipRequiredCheck(results, strict, "write-suggest-opportunity", "pass --write with MCP_SHADOW_WRITE=1");
  }

  if (adminToken) {
    results.push(
      await check("admin-tools-list", async () => {
        const result = await rpc(url, { jsonrpc: "2.0", id: 5, method: "tools/list" }, adminToken);
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        const tools = result.body?.result?.tools?.map((tool) => tool.name) ?? [];
        if (!failure && tools.length !== 16) return { failure: `tool_count_${tools.length}`, ms: result.ms };
        return { failure, hash: hash(tools), ms: result.ms };
      }),
    );
    results.push(
      await check("admin-list-applications", async () => {
        const result = await rpc(
          url,
          { jsonrpc: "2.0", id: 6, method: "tools/call", params: { name: "admin_list_applications", arguments: {} } },
          adminToken,
        );
        const failure = rpcFailed(result) || (result.status !== 200 ? `http_${result.status}` : null);
        return { failure, hash: failure ? undefined : hash(result.body?.result ?? result.body), ms: result.ms };
      }),
    );
  } else {
    console.log("· admin checks skipped (MCP_CONTRACT_ADMIN_TOKEN unset)");
    skipRequiredCheck(results, strict, "admin-checks", "MCP_CONTRACT_ADMIN_TOKEN unset");
  }

  // Probe and full capture both use ≥20 samples so p95 is not just max-of-5.
  // Probe keeps a single warmup to limit watch-loop wall time.
  const latencyOpts = probe ? { warmups: 1, samples: 20 } : { warmups: 3, samples: 20 };
  const initLatency = await latency(url, initMsg, undefined, "initialize", latencyOpts);
  console.log(`latency initialize: ${formatLatency(initLatency)} samples=${initLatency.samples}`);
  if (userToken) {
    const accountLatency = await latency(
      url,
      { jsonrpc: "2.0", id: 7, method: "tools/call", params: { name: "get_account_state", arguments: {} } },
      userToken,
      "get_account_state",
      latencyOpts,
    );
    console.log(`latency get_account_state: ${formatLatency(accountLatency)} samples=${accountLatency.samples}`);
  }

  if (baselineOut) await saveBaseline(baselineOut, initLatency);

  let latencyBreach = false;
  if (baseline && initLatency.p95 != null) {
    const limit = baseline.initializeP95 * 2;
    if (initLatency.p95 > limit) {
      latencyBreach = true;
      results.push({
        name: "latency-vs-baseline",
        ok: false,
        failure: `p95_${initLatency.p95.toFixed(1)}_gt_2x_${baseline.initializeP95.toFixed(1)}`,
        soft: true,
      });
      console.log(`✖ latency-vs-baseline (p95 ${initLatency.p95.toFixed(1)}ms > 2× ${baseline.initializeP95.toFixed(1)}ms)`);
      console.log("latency_breach=1 (exit 3; watch loop requires two consecutive rounds)");
    } else {
      results.push({ name: "latency-vs-baseline", ok: true });
      console.log(`✔ latency-vs-baseline (p95 ${initLatency.p95.toFixed(1)}ms ≤ 2× ${baseline.initializeP95.toFixed(1)}ms)`);
    }
  }

  const hardFailed = results.filter((result) => !result.ok && !result.soft);
  const softFailed = results.filter((result) => !result.ok && result.soft);
  console.log(`summary: ${results.length - hardFailed.length - softFailed.length}/${results.length} passed`);
  if (hardFailed.length) return 1;
  if (latencyBreach || softFailed.length) return EXIT_LATENCY_BREACH;
  return 0;
}

async function main() {
  if (flag("--negative")) {
    const mock = await startNegativeMock();
    try {
      const code = await run(mock.url, { probe: true });
      if (code === 0) {
        console.error("negative control unexpectedly passed");
        return 1;
      }
      console.log("negative control failed as expected");
      return 0;
    } finally {
      await mock.close();
    }
  }

  const url = arg("--url", process.env.MCP_SMOKE_URL);
  if (!url) {
    console.error("--url or MCP_SMOKE_URL is required");
    return 2;
  }
  return run(url, {
    probe: flag("--probe"),
    allowWrite: flag("--write"),
    requireAll: flag("--require-all"),
    baselineOut: arg("--baseline-out"),
    baselineIn: arg("--baseline-in"),
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(await main());

export { run, rpcFailed, hash, loadBaseline, challengeFailureReason, skipRequiredCheck };
