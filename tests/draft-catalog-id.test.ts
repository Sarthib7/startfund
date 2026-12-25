import test from "node:test";
import assert from "node:assert/strict";
process.env.RADAR_DB_PATH = ":memory:";
process.env.FREE_VISIBLE_OPPORTUNITIES = "5";
import { db } from "../lib/database";
import { POST } from "../app/api/draft/route";

const opp = (id: string) => ({
  id, title: `Listing ${id}`, kind: "Grant", region: "US", source: "Grants.gov",
  url: `https://example.com/${id}`, deadline: "2030-01-01", amount: null, currency: "USD",
  eligibility: null, description: "A test listing.", status: "Open", fetchedAt: new Date().toISOString(),
});

async function seed(n: number) {
  const store = await db();
  const items = [];
  for (let i = 1; i <= n; i++) items.push(opp(`cat-${i}`));
  await store.run("INSERT OR REPLACE INTO sources (name,scanned,data) VALUES (?,?,?)", "Grants.gov", new Date().toISOString(), JSON.stringify(items));
}

const post = (id: string) => POST(new Request("https://startfund.test/api/draft", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ id }),
}));

// Regression guard for the draft_outreach id-namespace gap (2026-12-25):
// ids returned by search_funding (catalog ids) must draft, while ids beyond
// the plan's visible cap must not (no paywall bypass).
test("draft accepts a visible catalog id and rejects a plan-locked one", async () => {
  await seed(7);
  const visible = await post("cat-1");
  assert.equal(visible.status, 200, `visible catalog id should draft, got ${visible.status}`);
  const body = await visible.json();
  assert.ok(body.subject && body.body, "template draft returned");

  const locked = await post("cat-6");
  assert.equal(locked.status, 404, `plan-locked catalog id must not draft, got ${locked.status}`);
});
