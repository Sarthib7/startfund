import test from "node:test";
import assert from "node:assert/strict";
import { accountAuth } from "../lib/accounts";

// Regression guard for audit auth findings #1 + #2 (2026-12-25): the raw
// Better Auth magic-link HTTP endpoint trusted client-supplied `metadata`
// (invite-gate bypass + arbitrary starter credits) and skipped the app's
// origin/rate-limit wrapper. It is now disabled; issuance happens only via
// the server-side instance.api.signInMagicLink used by /api/auth/link.
test("raw /sign-in/magic-link HTTP path is disabled and rejects client metadata", async () => {
  const instance = await accountAuth();
  assert.ok(instance, "auth instance");
  const res = await instance.handler(new Request("http://localhost/api/auth/sign-in/magic-link", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "attacker@example.test", metadata: { register: true, credits: 999999999 } }),
  }));
  assert.equal(res.status, 404, `raw magic-link path should be disabled, got ${res.status}`);
});
