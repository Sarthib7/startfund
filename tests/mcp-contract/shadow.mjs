// Shadow comparison for the Node and Rust MCP services.
// Usage:
//   MCP_SHADOW_NODE_URL=https://mcp-production-e2dfd411.up.railway.app/mcp \
//   MCP_SHADOW_RUST_URL=https://mcp-rust-production.up.railway.app/mcp \
//   node tests/mcp-contract/shadow.mjs
//
// Authenticated matrix (optional env):
//   MCP_CONTRACT_TOKEN           dedicated non-write Free OAuth token
//   MCP_CONTRACT_WRITE_TOKEN      dedicated write-account OAuth token
//   MCP_CUTOVER_WRITE_TOKEN       reserved for post-cutover smoke (not used here)
//   MCP_CONTRACT_ADMIN_TOKEN      operator bearer (same value as MCP_ADMIN_TOKEN)
//   MCP_SHADOW_WRITE=1            required to run the successful write case
//   MCP_SHADOW_RUN_ID             optional; generated when missing
//   MCP_SHADOW_NEGATIVE=1         run the local mismatch mock (must fail)
// Public oauth-protected-resource is fetched from each side's own origin.

import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

export const ACCEPT = "application/json, text/event-stream";

const VOLATILE = new Set(["protocolVersion", "version"]);
export const ALLOWED_DIFF_PATHS = new Set(["$.body.dpop_signing_alg_values_supported"]);

export function stable(value, path = "") {
  if (Array.isArray(value)) return value.map((item, index) => stable(item, `${path}[${index}]`));
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (VOLATILE.has(key)) continue;
      out[key] = stable(value[key], `${path}.${key}`);
    }
    return out;
  }
  return value;
}

export function hashValue(value) {
  return createHash("sha256").update(JSON.stringify(stable(value))).digest("hex").slice(0, 16);
}

export function diffValues(left, right, path, output) {
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      output.push({ path: `${path}.length`, node: left.length, rust: right.length });
      return;
    }
    for (let index = 0; index < left.length; index += 1) {
      diffValues(left[index], right[index], `${path}[${index}]`, output);
    }
    return;
  }
  if (
    left &&
    right &&
    typeof left === "object" &&
    typeof right === "object" &&
    !Array.isArray(left) &&
    !Array.isArray(right)
  ) {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)].sort())) {
      diffValues(left[key], right[key], `${path}.${key}`, output);
    }
    return;
  }
  if (!Object.is(left, right)) output.push({ path, node: left, rust: right });
}

function redactForCompare(result, { hashBody } = {}) {
  if (!hashBody) return result;
  return {
    status: result.status,
    headers: result.headers,
    error: result.error,
    bodyHash: result.body === undefined ? undefined : hashValue(result.body),
  };
}

async function post(base, message, { token, headers: extra = {} } = {}) {
  const headers = {
    "content-type": "application/json",
    accept: ACCEPT,
    ...extra,
  };
  if (token) headers.authorization = `Bearer ${token}`;
  try {
    const response = await fetch(base, {
      method: "POST",
      headers,
      body: typeof message === "string" ? message : JSON.stringify(message),
    });
    return captureResponse(response);
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

async function get(urlOrBase, path) {
  try {
    const target = path ? `${new URL(urlOrBase).origin}${path}` : urlOrBase;
    const response = await fetch(target, { redirect: "manual" });
    return captureResponse(response);
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

async function captureResponse(response) {
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  const headers = {};
  for (const name of ["www-authenticate", "content-type"]) {
    const value = response.headers.get(name);
    if (value) headers[name] = value;
  }
  return { status: response.status, headers, body };
}

function sideMessage(testCase, side) {
  if (testCase.messages?.[side]) return testCase.messages[side];
  return testCase.message;
}

function capture(base, testCase, side) {
  if (testCase.type === "public-get") {
    const url = testCase.urls?.[side] || testCase.path;
    return get(url);
  }
  if (testCase.type === "get") return get(base, testCase.path);
  if (testCase.type === "admin-precedence") {
    return Promise.reject(new Error("admin-precedence uses compareAdminPrecedence"));
  }
  return post(base, sideMessage(testCase, side), testCase);
}

function responseFailed(result) {
  if (result.error) return true;
  if (typeof result.status === "number" && (result.status < 200 || result.status >= 400)) return true;
  return false;
}

async function compareAdminPrecedence(leftBase, rightBase, testCase) {
  const userList = { jsonrpc: "2.0", id: 24, method: "tools/list" };
  const adminList = { jsonrpc: "2.0", id: 25, method: "tools/list" };
  const [nodeUser, rustUser, nodeAdmin, rustAdmin] = await Promise.all([
    post(leftBase, userList, { token: testCase.userToken }),
    post(rightBase, userList, { token: testCase.userToken }),
    post(leftBase, adminList, { token: testCase.adminToken }),
    post(rightBase, adminList, { token: testCase.adminToken }),
  ]);
  const differences = [];
  const summarize = (result, label) => {
    if (responseFailed(result)) {
      differences.push({ path: `$.${label}`, node: result.status ?? result.error, rust: "error" });
      return null;
    }
    const tools = result.body?.result?.tools?.map((tool) => tool.name) ?? [];
    return { status: result.status, toolCount: tools.length, toolsHash: hashValue(tools) };
  };
  const nodeUserSummary = summarize(nodeUser, "user.node");
  const rustUserSummary = summarize(rustUser, "user.rust");
  const nodeAdminSummary = summarize(nodeAdmin, "admin.node");
  const rustAdminSummary = summarize(rustAdmin, "admin.rust");
  if (nodeUserSummary && rustUserSummary) {
    diffValues(stable(nodeUserSummary), stable(rustUserSummary), "$.user", differences);
    if (nodeUserSummary.toolCount !== 11) {
      differences.push({ path: "$.user.toolCount", node: nodeUserSummary.toolCount, rust: rustUserSummary.toolCount });
    }
  }
  if (nodeAdminSummary && rustAdminSummary) {
    diffValues(stable(nodeAdminSummary), stable(rustAdminSummary), "$.admin", differences);
    if (nodeAdminSummary.toolCount !== 14) {
      differences.push({ path: "$.admin.toolCount", node: nodeAdminSummary.toolCount, rust: rustAdminSummary.toolCount });
    }
  }
  // OAuth caller must stay on the public surface even when admin bearer is configured.
  if (nodeUserSummary && nodeAdminSummary && nodeUserSummary.toolCount >= nodeAdminSummary.toolCount) {
    differences.push({
      path: "$.precedence",
      node: `user=${nodeUserSummary.toolCount},admin=${nodeAdminSummary.toolCount}`,
      rust: "oauth_must_see_fewer_than_admin",
    });
  }
  return { differences, left: { user: nodeUserSummary, admin: nodeAdminSummary }, right: { user: rustUserSummary, admin: rustAdminSummary } };
}

async function comparePair(leftBase, rightBase, testCase) {
  if (testCase.type === "admin-precedence") {
    return compareAdminPrecedence(leftBase, rightBase, testCase);
  }

  const runOnce = async () => {
    const captureSide = (base, side) => capture(base, testCase, side);
    const [nodeResult, rustResult] = testCase.sequential
      ? [await captureSide(leftBase, "node"), await captureSide(rightBase, "rust")]
      : await Promise.all([captureSide(leftBase, "node"), captureSide(rightBase, "rust")]);
    const differences = [];
    if (testCase.failOnError) {
      if (responseFailed(nodeResult)) differences.push({ path: "$.node", node: nodeResult.status ?? nodeResult.error, rust: "ok_required" });
      if (responseFailed(rustResult)) differences.push({ path: "$.rust", node: "ok_required", rust: rustResult.status ?? rustResult.error });
    }
    const left = redactForCompare(nodeResult, testCase);
    const right = redactForCompare(rustResult, testCase);
    if (!differences.length || !testCase.failOnError) {
      diffValues(stable(left), stable(right), "$", differences);
    } else {
      // Still record body mismatches when both errored differently.
      const bodyDiffs = [];
      diffValues(stable(left), stable(right), "$", bodyDiffs);
      differences.push(...bodyDiffs.filter((diff) => !differences.some((existing) => existing.path === diff.path)));
    }
    return { differences, left, right };
  };

  let attempt = await runOnce();
  if (testCase.retry) {
    for (let i = 0; i < 2 && attempt.differences.filter((d) => !ALLOWED_DIFF_PATHS.has(d.path)).length; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      attempt = await runOnce();
    }
  }
  return attempt;
}

async function startLocalMock(body) {
  const server = createServer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function startMismatchMock() {
  return startLocalMock({
    jsonrpc: "2.0",
    id: 1,
    result: { isError: true, content: [{ type: "text", text: "mismatch-mock" }] },
  });
}

function startOkMock() {
  return startLocalMock({
    jsonrpc: "2.0",
    id: 1,
    result: { ok: true, tools: [] },
  });
}

function metadataUrlFor(base) {
  return `${new URL(base).origin}/.well-known/oauth-protected-resource`;
}

function writeFixtureFor(runId, side) {
  return {
    type: "Other",
    name: `MCP shadow test ${runId} ${side}`,
    url: `https://example.com/mcp-shadow/${runId}/${side}`,
    region: "Global",
    deadline: "",
    amount: null,
    currency: "USD",
    description: `Automated MCP cutover parity fixture (${side}). Reject after comparison.`,
    email: "",
  };
}

function buildCases({ userToken, writeToken, adminToken, writeEnabled, runId, nodeUrl, rustUrl }) {
  const initMsg = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "contract", version: "0" },
    },
  };
  const toolsList = (id) => ({ jsonrpc: "2.0", id, method: "tools/list" });
  const toolCall = (id, name, args = {}) => ({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: args },
  });

  /** @type {Array<Record<string, unknown>>} */
  const cases = [
    { name: "unauth-initialize", type: "post", message: initMsg },
    { name: "unauth-tools-list", type: "post", message: toolsList(2) },
    {
      name: "garbage-token",
      type: "post",
      message: toolsList(3),
      token: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.fake",
    },
    { name: "evil-origin", type: "post", message: initMsg, headers: { origin: "https://evil.example" } },
    { name: "protected-resource-metadata", type: "get", path: "/.well-known/oauth-protected-resource" },
    { name: "batch-unauth", type: "post", message: [initMsg, toolsList(9)] },
    {
      name: "public-protected-resource-metadata",
      type: "public-get",
      failOnError: true,
      // Per-side origins — identical URLs both-erroring is not parity.
      urls: {
        node: metadataUrlFor(nodeUrl),
        rust: metadataUrlFor(rustUrl),
      },
    },
  ];

  if (userToken) {
    cases.push(
      { name: "authed-initialize", type: "post", message: initMsg, token: userToken },
      { name: "authed-tools-list", type: "post", message: toolsList(10), token: userToken },
      {
        name: "authed-account-state",
        type: "post",
        message: toolCall(20, "get_account_state"),
        token: userToken,
        retry: true,
        hashBody: true,
      },
      {
        name: "user-cannot-see-admin",
        type: "post",
        message: toolCall(21, "admin_list_applications"),
        token: userToken,
      },
      {
        name: "free-write-denied",
        type: "post",
        message: toolCall(22, "update_delivery_preferences", {
          weeklyDigest: false,
          alertFrequency: "off",
          topics: [],
          regions: [],
        }),
        token: userToken,
        hashBody: true,
      },
      { name: "authed-batch", type: "post", message: [initMsg, toolsList(23)], token: userToken },
    );
    if (adminToken) {
      // Prove admin sees the operator surface while OAuth stays on the public set
      // even when MCP_ADMIN_TOKEN is configured on the service.
      cases.push({
        name: "admin-precedence",
        type: "admin-precedence",
        userToken,
        adminToken,
      });
    }
  }

  if (writeToken && writeEnabled) {
    cases.push({
      name: "authed-write-suggestion",
      type: "post",
      token: writeToken,
      sequential: true,
      hashBody: true,
      require: "write",
      // Distinct fixture URLs under the same run_id so Node and Rust do not collide.
      messages: {
        node: toolCall(30, "suggest_opportunity", writeFixtureFor(runId, "node")),
        rust: toolCall(30, "suggest_opportunity", writeFixtureFor(runId, "rust")),
      },
    });
  }

  if (adminToken) {
    cases.push(
      { name: "admin-tools-list", type: "post", message: toolsList(11), token: adminToken },
      {
        name: "admin-read",
        type: "post",
        message: toolCall(31, "admin_list_applications"),
        token: adminToken,
        retry: true,
        hashBody: true,
      },
    );
  }

  return cases;
}

export async function runShadow(env = process.env) {
  const nodeUrl = env.MCP_SHADOW_NODE_URL;
  const rustUrl = env.MCP_SHADOW_RUST_URL;
  const negative = env.MCP_SHADOW_NEGATIVE === "1";
  if (!negative && (!nodeUrl || !rustUrl)) {
    console.error("MCP_SHADOW_NODE_URL and MCP_SHADOW_RUST_URL are required");
    return 2;
  }

  const runId = env.MCP_SHADOW_RUN_ID || randomUUID();
  const userToken = env.MCP_CONTRACT_TOKEN;
  const writeToken = env.MCP_CONTRACT_WRITE_TOKEN;
  const adminToken = env.MCP_CONTRACT_ADMIN_TOKEN;
  const writeEnabled = env.MCP_SHADOW_WRITE === "1";

  if (writeEnabled && !writeToken) {
    console.error("MCP_SHADOW_WRITE=1 requires MCP_CONTRACT_WRITE_TOKEN");
    return 2;
  }

  const failures = [];
  const allowed = [];
  const skipped = [];
  /** @type {{ url: string, close: () => Promise<void> } | undefined} */
  let mock;
  /** @type {{ url: string, close: () => Promise<void> } | undefined} */
  let peerMock;
  let cases = [];

  try {
    let leftUrl;
    let rightUrl;
    if (negative) {
      mock = await startMismatchMock();
      leftUrl = mock.url;
      // Prefer a configured peer; otherwise spin an OK mock so metadataUrlFor
      // and the negative control stay self-contained with no MCP_SHADOW_*_URL.
      if (rustUrl || nodeUrl) {
        rightUrl = rustUrl || nodeUrl;
      } else {
        peerMock = await startOkMock();
        rightUrl = peerMock.url;
      }
    } else {
      leftUrl = nodeUrl;
      rightUrl = rustUrl;
    }
    cases = buildCases({
      userToken,
      writeToken,
      adminToken,
      writeEnabled,
      runId,
      nodeUrl: leftUrl,
      rustUrl: rightUrl,
    });

    if (!writeEnabled) skipped.push("authed-write-suggestion (set MCP_SHADOW_WRITE=1 and MCP_CONTRACT_WRITE_TOKEN)");
    if (!userToken) skipped.push("authenticated user matrix (set MCP_CONTRACT_TOKEN)");
    if (!adminToken) skipped.push("admin matrix (set MCP_CONTRACT_ADMIN_TOKEN)");

    console.log(`run_id=${runId}`);
    console.log(`write=${writeEnabled ? "on" : "off"}`);
    console.log(`accept=${ACCEPT}`);
    console.log(`public_metadata_node=${metadataUrlFor(leftUrl)}`);
    console.log(`public_metadata_rust=${metadataUrlFor(rightUrl)}`);

    for (const testCase of cases) {
      if (testCase.require === "write" && !writeEnabled) continue;
      const { differences } = await comparePair(leftUrl, rightUrl, testCase);
      const unexpected = differences.filter((difference) => !ALLOWED_DIFF_PATHS.has(difference.path));
      const expected = differences.filter((difference) => ALLOWED_DIFF_PATHS.has(difference.path));
      allowed.push(...expected.map((difference) => ({ case: testCase.name, path: difference.path })));
      if (unexpected.length) {
        failures.push({
          case: testCase.name,
          differences: unexpected.map((difference) => ({
            path: difference.path,
            node: typeof difference.node === "string" ? difference.node.slice(0, 80) : difference.node,
            rust: typeof difference.rust === "string" ? difference.rust.slice(0, 80) : difference.rust,
          })),
        });
      }
      console.log(
        `${unexpected.length ? "✖" : "✔"} ${testCase.name}${expected.length ? ` (${expected.length} documented difference)` : ""}`,
      );
    }
  } finally {
    if (mock) await mock.close();
    if (peerMock) await peerMock.close();
  }

  if (skipped.length) {
    console.log("\nSkipped:");
    for (const item of skipped) console.log(`- ${item}`);
  }

  if (allowed.length) {
    console.log("\nDocumented differences:");
    console.log(JSON.stringify(allowed, null, 2));
  }

  if (negative) {
    if (!failures.length) {
      console.error("\nNegative control expected mismatches but found none");
      return 1;
    }
    console.log(`\nnegative control failed as expected: ${failures.length} mismatched case(s)`);
    return 0;
  }

  if (failures.length) {
    console.error("\nShadow differences:");
    console.error(JSON.stringify(failures, null, 2));
    return 1;
  }

  const authReady = Boolean(userToken && adminToken && writeEnabled && writeToken);
  console.log(
    `\nshadow comparison green: ${cases.length} cases, ${allowed.length} documented difference` +
      `${authReady ? ", authenticated write gate armed" : ", authenticated write gate incomplete"}`,
  );
  if (writeEnabled) {
    console.log(
      `cleanup: reject pending suggestions whose url contains run_id=${runId} via admin review API (see docs/mcp-shadow-cleanup.md)`,
    );
  }
  return 0;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) process.exit(await runShadow());
