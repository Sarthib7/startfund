import test from "node:test";
import assert from "node:assert/strict";
import { uniformClientMetadataFetch } from "../lib/mcp-oauth-options";

test("every metadata fetch failure collapses to one indistinguishable 404", async () => {
  const timedOut = uniformClientMetadataFetch(async () => { throw new Error("fetch timed out after 5000ms"); });
  assert.equal((await timedOut("https://example.com/x.json")).status, 404);

  const serverError = uniformClientMetadataFetch(async () => new Response(null, { status: 500 }));
  assert.equal((await serverError("https://example.com/x.json")).status, 404);

  const wrongType = uniformClientMetadataFetch(async () =>
    new Response("x", { status: 200, headers: { "content-type": "text/markdown; charset=utf-8" } }));
  assert.equal((await wrongType("https://example.com/x.md")).status, 404);
});

test("a valid JSON metadata document passes through unchanged", async () => {
  const real = new Response('{"a":1}', { status: 200, headers: { "content-type": "application/json" } });
  const passthrough = uniformClientMetadataFetch(async () => real);
  assert.equal(await passthrough("https://example.com/x.json"), real);
});
