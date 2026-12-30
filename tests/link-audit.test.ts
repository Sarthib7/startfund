import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../lib/database";
import { linkHealth, linkTargets } from "../lib/link-checks";

process.env.RADAR_DB_LOCAL = "1";
process.env.RADAR_DB_PATH = ":memory:";

const now = Date.parse("2027-03-01T12:00:00.000Z");
const nowIso = new Date(now).toISOString();
const past = "2027-02-28T00:00:00.000Z";
const future = "2027-03-02T00:00:00.000Z";

test("linkHealth: empty link_checks reports every target as missing", async () => {
  const targets = await linkTargets();
  const health = await linkHealth(now);
  assert.equal(health.now, now);
  assert.equal(health.targets, targets.size);
  assert.ok(health.targets > 0, "static offers contribute targets");
  assert.equal(health.tracked, 0);
  assert.equal(health.missingTargets, targets.size);
  assert.equal(health.orphaned, 0);
  assert.deepEqual(health.state, { ok: 0, gone: 0, unknown: 0 });
  assert.equal(health.due, 0);
  assert.equal(health.reported, 0);
  assert.equal(health.needsBrowser, 0);
  assert.equal(health.missingQuotes, 0);
  assert.equal(health.lastChecked, null);
});

test("linkHealth: counts states, due/reported/needsBrowser/missingQuotes, missing targets and orphans", async () => {
  const store = await db();
  const upsert = "INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data";
  const listed = ["https://health-ok.test", "https://health-gone.test", "https://health-unknown.test", "https://health-missing.test"];
  await store.run(upsert, "Official program links", nowIso, JSON.stringify(listed.map(url => ({ url, signal: false }))));
  const insert = "INSERT INTO link_checks(url,state,checked,next_check,reported,needs_browser,quote_state) VALUES (?,?,?,?,?,?,?)";
  await store.run(insert, "https://health-ok.test", "ok", "2027-02-20T00:00:00.000Z", nowIso, 0, 1, "missing");
  await store.run(insert, "https://health-gone.test", "gone", "2027-02-25T00:00:00.000Z", past, 1, 0, "found");
  await store.run(insert, "https://health-unknown.test", "unknown", "2027-02-19T00:00:00.000Z", future, 0, 0, null);
  await store.run(insert, "https://orphan.test", "ok", "2027-02-26T00:00:00.000Z", future, 0, 1, null);

  const targets = await linkTargets();
  const health = await linkHealth(now);
  assert.equal(health.targets, targets.size);
  assert.equal(health.tracked, 4);
  assert.equal(health.missingTargets, targets.size - 3, "three tracked URLs are targets; the other listed target is missing");
  assert.equal(health.orphaned, 1);
  assert.deepEqual(health.state, { ok: 2, gone: 1, unknown: 1 });
  assert.equal(health.due, 2, "next_check equal to now and earlier are due");
  assert.equal(health.reported, 1);
  assert.equal(health.needsBrowser, 2);
  assert.equal(health.missingQuotes, 1);
  assert.equal(health.lastChecked, "2027-02-26T00:00:00.000Z");
});

test("linkHealth: makes no network calls and does not mutate the database", async () => {
  const store = await db();
  const beforeChecks = await store.all("SELECT * FROM link_checks ORDER BY url");
  const beforeSources = await store.all("SELECT * FROM sources ORDER BY name");
  const originalFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = (async () => { fetchCalls++; throw new Error("network disabled"); }) as typeof fetch;
  let health;
  try {
    health = await linkHealth(now);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(fetchCalls, 0);
  assert.equal(health.tracked, beforeChecks.length);
  assert.deepEqual(await store.all("SELECT * FROM link_checks ORDER BY url"), beforeChecks);
  assert.deepEqual(await store.all("SELECT * FROM sources ORDER BY name"), beforeSources);
});
