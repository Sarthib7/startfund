// Shadow comparison for the Node and Rust MCP services. Runs the frozen golden
// corpus against both endpoints and reports field-level differences.
// Usage:
//   MCP_SHADOW_NODE_URL=https://mcp-production-e2dfd411.up.railway.app/mcp \
//   MCP_SHADOW_RUST_URL=https://mcp-rust-production.up.railway.app/mcp \
//   node tests/mcp-contract/shadow.mjs

const nodeUrl = process.env.MCP_SHADOW_NODE_URL;
const rustUrl = process.env.MCP_SHADOW_RUST_URL;
if (!nodeUrl || !rustUrl) {
  console.error("MCP_SHADOW_NODE_URL and MCP_SHADOW_RUST_URL are required");
  process.exit(2);
}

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

const cases = [
  { name: "unauth-initialize", type: "post", message: initMsg },
  { name: "unauth-tools-list", type: "post", message: { jsonrpc: "2.0", id: 2, method: "tools/list" } },
  {
    name: "garbage-token",
    type: "post",
    message: { jsonrpc: "2.0", id: 3, method: "tools/list" },
    token: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.fake",
  },
  { name: "evil-origin", type: "post", message: initMsg, headers: { origin: "https://evil.example" } },
  { name: "protected-resource-metadata", type: "get", path: "/.well-known/oauth-protected-resource" },
  {
    name: "batch-unauth",
    type: "post",
    message: [initMsg, { jsonrpc: "2.0", id: 9, method: "tools/list" }],
  },
];

if (process.env.MCP_CONTRACT_TOKEN) {
  cases.push(
    { name: "authed-initialize", type: "post", message: initMsg, token: process.env.MCP_CONTRACT_TOKEN },
    { name: "authed-tools-list", type: "post", message: { jsonrpc: "2.0", id: 10, method: "tools/list" }, token: process.env.MCP_CONTRACT_TOKEN },
  );
}
if (process.env.MCP_CONTRACT_ADMIN_TOKEN) {
  cases.push({ name: "admin-tools-list", type: "post", message: { jsonrpc: "2.0", id: 11, method: "tools/list" }, token: process.env.MCP_CONTRACT_ADMIN_TOKEN });
}

// Version negotiation is implementation metadata. Tool schemas are not volatile:
// both services are live at the same time and must expose the same tool surface.
const VOLATILE = new Set(["protocolVersion", "version"]);

// The production app-layer protected-resource endpoint emits DPoP algorithms.
// The direct Node upstream does not. Rust serves the production-pinned field so
// the standalone golden harness matches the app-domain contract. This is the
// only structural allowance; every other field must match exactly.
const ALLOWED_DIFF_PATHS = new Set(["$.body.dpop_signing_alg_values_supported"]);

function stable(value, path = "") {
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

async function post(base, message, { token, headers: extra = {} } = {}) {
  const headers = { "content-type": "application/json", ...extra };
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

async function get(base, path) {
  try {
    const response = await fetch(`${new URL(base).origin}${path}`, { redirect: "manual" });
    return captureResponse(response);
  } catch (error) {
    return { error: String(error?.message ?? error) };
  }
}

async function captureResponse(response) {
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  const headers = {};
  for (const name of ["www-authenticate", "content-type"]) {
    const value = response.headers.get(name);
    if (value) headers[name] = value;
  }
  return { status: response.status, headers, body };
}

function capture(base, testCase) {
  return testCase.type === "get"
    ? get(base, testCase.path)
    : post(base, testCase.message, testCase);
}

function diffValues(left, right, path, output) {
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      output.push({ path: `${path}.length`, node: left.length, rust: right.length });
      return;
    }
    for (let index = 0; index < left.length; index += 1) diffValues(left[index], right[index], `${path}[${index}]`, output);
    return;
  }
  if (left && right && typeof left === "object" && typeof right === "object" && !Array.isArray(left) && !Array.isArray(right)) {
    for (const key of new Set([...Object.keys(left), ...Object.keys(right)].sort())) {
      diffValues(left[key], right[key], `${path}.${key}`, output);
    }
    return;
  }
  if (!Object.is(left, right)) output.push({ path, node: left, rust: right });
}

const failures = [];
const allowed = [];
for (const testCase of cases) {
  const [nodeResult, rustResult] = await Promise.all([capture(nodeUrl, testCase), capture(rustUrl, testCase)]);
  const differences = [];
  diffValues(stable(nodeResult), stable(rustResult), "$", differences);
  const unexpected = differences.filter((difference) => !ALLOWED_DIFF_PATHS.has(difference.path));
  const expected = differences.filter((difference) => ALLOWED_DIFF_PATHS.has(difference.path));
  allowed.push(...expected.map((difference) => ({ case: testCase.name, ...difference })));
  if (unexpected.length) failures.push({ case: testCase.name, differences: unexpected });
  console.log(`${unexpected.length ? "✖" : "✔"} ${testCase.name}${expected.length ? ` (${expected.length} documented difference)` : ""}`);
}

if (allowed.length) {
  console.log("\nDocumented differences:");
  console.log(JSON.stringify(allowed, null, 2));
}
if (failures.length) {
  console.error("\nShadow differences:");
  console.error(JSON.stringify(failures, null, 2));
  process.exit(1);
}
console.log(`\nshadow comparison green: ${cases.length} cases, ${allowed.length} documented difference`);
