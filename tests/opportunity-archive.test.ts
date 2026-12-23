import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../lib/database";
import { sourceRows } from "../lib/store";
import { archiveDropped } from "../lib/archive";
import { sources } from "../lib/sources";
import type { Opportunity } from "../lib/domain";

const source = "Grants.gov";
const item = (id: string, extra: Partial<Opportunity> = {}): Opportunity => ({
  id, title: `Notice ${id}`, kind: "Grant", region: "US", source,
  url: `https://grants.example.test/${id}`, deadline: "2040-12-31",
  amount: null, currency: "USD", eligibility: null,
  fetchedAt: "2026-01-01T00:00:00.000Z", status: "Open", ...extra,
});

test("dropped listings are archived as delisted without touching the live table", async t => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  let next: Opportunity[] = [];
  t.mock.method(sources, source, async (at: string) => next.map(i => ({ ...i, fetchedAt: at })));
  const refresh = async (items: Opportunity[]) => {
    next = items;
    const result = await sourceRows(source);
    assert.equal(result.warning, undefined);
    // Age the scan so the next sourceRows call re-crawls instead of serving the TTL cache.
    await store.run("UPDATE sources SET scanned='2020-01-01T00:00:00.000Z' WHERE name=?", source);
    return result;
  };
  const liveRows = () => store.all("SELECT id,program_id,data FROM opportunities WHERE source=? ORDER BY id", source);
  const archiveRows = () => store.all("SELECT * FROM opportunity_archive WHERE source=? ORDER BY id", source);

  const A = item("A"), B = item("B", { programId: "prog-b", description: "Retain me" });
  await refresh([A, B]);
  assert.deepEqual((await liveRows()).map(r => r.id), ["A", "B"]);
  assert.deepEqual(await archiveRows(), []);

  // Capture B exactly as stored so we can prove zero data loss after it is dropped.
  const [storedB] = await store.all("SELECT data FROM opportunities WHERE source=? AND id='B'", source);
  const withoutArchive = (await refresh([A])).items;

  // (a) B is archived as delisted; A stays live.
  const archived = await archiveRows();
  assert.equal(archived.length, 1);
  assert.equal(archived[0].id, "B");
  assert.equal(archived[0].closeReason, "delisted");
  assert.equal(archived[0].program_id, "prog-b");
  assert.notEqual(archived[0].firstSeen, null);
  assert.equal(archived[0].lastSeen, archived[0].closedAt);
  // (c) No data loss: the archived data is byte-identical to the last live row.
  assert.equal(archived[0].data, storedB.data);
  assert.equal(JSON.parse(String(archived[0].data)).description, "Retain me");
  // (d) The live table is exactly what a no-archive refresh would produce.
  const live = await liveRows();
  assert.deepEqual(live.map(r => r.id), withoutArchive.map(i => i.id));
  assert.deepEqual(live.map(r => r.data), withoutArchive.map(i => JSON.stringify(i)));

  // (b) A further refresh without B leaves the archive idempotent: one row, firstSeen unchanged.
  const firstSeen = archived[0].firstSeen;
  await refresh([A]);
  const still = await archiveRows();
  assert.equal(still.length, 1);
  assert.equal(still[0].firstSeen, firstSeen);
  assert.equal(still[0].closeReason, "delisted");
});

test("closed listings in the current feed are archived as expired while staying live", async t => {
  const store = await db();
  let next: Opportunity[] = [];
  t.mock.method(sources, source, async (at: string) => next.map(i => ({ ...i, fetchedAt: at })));
  const A = item("A2"), C = item("C2", { deadline: "2020-01-01" });
  next = [A, C];
  const result = await sourceRows(source);
  assert.equal(result.warning, undefined);
  const archived = await store.all("SELECT * FROM opportunity_archive WHERE source=? AND id='C2'", source);
  assert.equal(archived.length, 1);
  assert.equal(archived[0].closeReason, "expired");
  assert.equal(JSON.parse(String(archived[0].data)).deadline, "2020-01-01");
  // The live path is unchanged: expired items remain in opportunities exactly as before.
  const live = await store.all("SELECT id FROM opportunities WHERE source=? AND id IN ('A2','C2') ORDER BY id", source);
  assert.deepEqual(live.map(r => r.id), ["A2", "C2"]);
});

test("archiveDropped upsert is idempotent: firstSeen preserved, lastSeen and count updated", async () => {
  const store = await db();
  const helperSource = "Archive helper source";
  const prior = [{ id: "X", program_id: "prog-x", data: JSON.stringify({ ...item("X"), source: helperSource }) }];
  assert.equal(await archiveDropped(store, helperSource, prior, [], "2026-01-01T00:00:00.000Z"), 1);
  assert.equal(await archiveDropped(store, helperSource, prior, [], "2026-02-01T00:00:00.000Z"), 1);
  const rows = await store.all("SELECT * FROM opportunity_archive WHERE source=?", helperSource);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].firstSeen, "2026-01-01T00:00:00.000Z");
  assert.equal(rows[0].lastSeen, "2026-02-01T00:00:00.000Z");
  assert.equal(rows[0].closedAt, "2026-02-01T00:00:00.000Z");
  assert.equal(rows[0].program_id, "prog-x");
  assert.equal(rows[0].data, prior[0].data);
});
