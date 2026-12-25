import test from "node:test";
import assert from "node:assert/strict";
import { GET } from "../app/api/agent/updates/route";

// Regression guard for audit auth #4 / frontend #2 (2026-12-25): a JWT-shaped
// bearer that fails verification used to fall through to anonymous visitor
// identity because the route did not pass bearerOnly. It must now 401.
test("agent updates rejects a forged JWT-shaped bearer", async () => {
  const forged = "eyJhbGciOiJFUzI1NiJ9.eyJzdWIiOiJ4In0.invalid";
  const res = await GET(new Request("https://startfund.test/api/agent/updates", {
    headers: { authorization: `Bearer ${forged}` },
  }));
  assert.equal(res.status, 401, `forged bearer should 401, got ${res.status}`);
});

test("agent updates rejects a missing bearer", async () => {
  const res = await GET(new Request("https://startfund.test/api/agent/updates"));
  assert.equal(res.status, 401);
});
