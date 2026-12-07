// Contract freeze harness (M0). Pins the externally visible wire behavior of
// the MCP server. Goldens captured from the production Node implementation;
// the Rust parity server must match them.
// Run: MCP_CONTRACT_URL=https://startfund.ironvale.llc/mcp node --test tests/mcp-contract/contract.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore harness is plain js
import { post, get, checkGolden } from "./harness.mjs";

const initMsg = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "contract", version: "0" } } };

test("unauthenticated initialize is rejected with the pinned challenge shape", async () => {
  const r = await post(initMsg);
  const verdict = checkGolden("unauth-initialize", { status: r.status, headers: r.headers, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});

test("unauthenticated tools/list is rejected identically", async () => {
  const r = await post({ jsonrpc: "2.0", id: 2, method: "tools/list" });
  const verdict = checkGolden("unauth-tools-list", { status: r.status, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});

test("garbage bearer token error shape", async () => {
  const r = await post({ jsonrpc: "2.0", id: 3, method: "tools/list" }, { token: "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ4In0.fake" });
  const verdict = checkGolden("garbage-token", { status: r.status, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});

test("forbidden origin is rejected before auth", async () => {
  const r = await post(initMsg, { headers: { origin: "https://evil.example" } });
  const verdict = checkGolden("evil-origin", { status: r.status, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});

test("protected resource metadata shape", async () => {
  const r = await get("/.well-known/oauth-protected-resource");
  const verdict = checkGolden("protected-resource-metadata", { status: r.status, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});

test("batch array unauthenticated behavior", async () => {
  const r = await post([initMsg, { jsonrpc: "2.0", id: 9, method: "tools/list" }]);
  const verdict = checkGolden("batch-unauth", { status: r.status, body: r.body });
  if (verdict.captured) return;
  assert.ok(verdict.pass, verdict.error ?? "mismatch");
});
