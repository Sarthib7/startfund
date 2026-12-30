import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../lib/database";
import { sweepExpiredOpportunities } from "../lib/expiry-sweep";
import type { Opportunity } from "../lib/domain";

process.env.RADAR_DB_LOCAL = "1";
process.env.RADAR_DB_PATH = ":memory:";
const store = await db();
const source = "Grants.gov";
const now = "2026-06-01T00:00:00.000Z";

const item = (id: string, extra: Partial<Opportunity> = {}): Opportunity => ({
  id, title: `Notice ${id}`, kind: "Grant", region: "US", source,
  url: `https://grants.example.test/${id}`, deadline: "2040-12-31",
  amount: null, currency: "USD", eligibility: null,
  fetchedAt: "2026-01-01T00:00:00.000Z", status: "Open", ...extra,
});

async function reset() {
  await store.batch([
    { sql: "DELETE FROM opportunities" },
    { sql: "DELETE FROM opportunity_archive" },
  ]);
}

async function live(opportunity: Opportunity) {
  await store.run("INSERT INTO opportunities(id,source,program_id,data) VALUES (?,?,?,?)",
    opportunity.id, opportunity.source, opportunity.programId ?? null, JSON.stringify(opportunity));
}

async function archived(opportunity: Opportunity, closeReason: string, firstSeen: string) {
  await store.run(`INSERT INTO opportunity_archive (id,source,program_id,data,firstSeen,lastSeen,closedAt,closeReason)
    VALUES (?,?,?,?,?,?,?,?)`,
    opportunity.id, opportunity.source, opportunity.programId ?? null, JSON.stringify(opportunity),
    firstSeen, firstSeen, firstSeen, closeReason);
}

test("expired rows are archived as expired while live rows remain", async () => {
  await reset();
  const A = item("A"), B = item("B", { deadline: "2020-01-01", programId: "prog-b" });
  await live(A);
  await live(B);

  const result = await sweepExpiredOpportunities({ now, store });
  assert.deepEqual(result, {
    now, scanned: 2, open: 1, closed: 1, newlyArchived: 1, reopened: 0,
    archiveExpired: 1, archiveDelisted: 0, archiveTotal: 1,
  });

  const liveRows = await store.all("SELECT id FROM opportunities WHERE source=? ORDER BY id", source);
  assert.deepEqual(liveRows.map(row => row.id), ["A", "B"]);

  const rows = await store.all("SELECT * FROM opportunity_archive WHERE source=? ORDER BY id", source);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "B");
  assert.equal(rows[0].closeReason, "expired");
  assert.equal(rows[0].program_id, "prog-b");
  assert.equal(rows[0].firstSeen, now);
  assert.equal(rows[0].lastSeen, now);
  assert.equal(rows[0].closedAt, now);
  assert.equal(JSON.parse(String(rows[0].data)).deadline, "2020-01-01");
});

test("delisted archive rows are retained and firstSeen/closeReason survive an idempotent rerun", async () => {
  await reset();
  const A = item("A");
  const B = item("B", { deadline: "2020-01-01" });
  const C = item("C", { deadline: "2020-02-01" });
  const D = item("D", { deadline: "2021-01-01" });
  await live(A);
  await live(B);
  await live(C);
  const oldB = "2024-01-01T00:00:00.000Z";
  const oldD = "2023-01-01T00:00:00.000Z";
  await archived({ ...B, deadline: "2019-01-01" }, "expired", oldB);
  await archived(D, "delisted", oldD);

  const first = await sweepExpiredOpportunities({ now, store });
  assert.deepEqual(first, {
    now, scanned: 3, open: 1, closed: 2, newlyArchived: 1, reopened: 0,
    archiveExpired: 2, archiveDelisted: 1, archiveTotal: 3,
  });

  const afterFirst = await store.all("SELECT * FROM opportunity_archive ORDER BY source,id");
  const b = afterFirst.find(row => row.id === "B")!;
  const c = afterFirst.find(row => row.id === "C")!;
  const d = afterFirst.find(row => row.id === "D")!;
  assert.equal(b.firstSeen, oldB);
  assert.equal(b.closeReason, "expired");
  assert.equal(JSON.parse(String(b.data)).deadline, "2020-01-01");
  assert.equal(c.firstSeen, now);
  assert.equal(c.closeReason, "expired");
  assert.equal(d.firstSeen, oldD);
  assert.equal(d.closeReason, "delisted");
  assert.equal(d.lastSeen, oldD);
  assert.equal(JSON.parse(String(d.data)).id, "D");

  const second = await sweepExpiredOpportunities({ now, store });
  assert.deepEqual(second, {
    now, scanned: 3, open: 1, closed: 2, newlyArchived: 0, reopened: 0,
    archiveExpired: 2, archiveDelisted: 1, archiveTotal: 3,
  });
  assert.deepEqual(await store.all("SELECT * FROM opportunity_archive ORDER BY source,id"), afterFirst);
  const liveRows = await store.all("SELECT id FROM opportunities WHERE source=? ORDER BY id", source);
  assert.deepEqual(liveRows.map(row => row.id), ["A", "B", "C"]);
});

test("archived current open rows are reopened per source while unrelated archive rows remain", async () => {
  await reset();
  const A = item("A"), B = item("B");
  const D = item("D", { deadline: "2021-01-01" });
  const other = "TED";
  await live(A);
  await live(B);
  await archived(A, "expired", "2024-06-01T00:00:00.000Z");
  await archived(D, "delisted", "2024-01-01T00:00:00.000Z");
  await archived({ ...A, source: other }, "delisted", "2024-02-01T00:00:00.000Z");

  const result = await sweepExpiredOpportunities({ now, store });
  assert.deepEqual(result, {
    now, scanned: 2, open: 2, closed: 0, newlyArchived: 0, reopened: 1,
    archiveExpired: 0, archiveDelisted: 2, archiveTotal: 2,
  });

  const rows = await store.all("SELECT id,source,closeReason FROM opportunity_archive ORDER BY source,id");
  assert.deepEqual(rows.map(row => [row.id, row.source, row.closeReason]), [
    ["D", source, "delisted"],
    ["A", other, "delisted"],
  ]);
  const liveRows = await store.all("SELECT id FROM opportunities WHERE source=? ORDER BY id", source);
  assert.deepEqual(liveRows.map(row => row.id), ["A", "B"]);
});

test("empty database sweep is a no-op with zero counts", async () => {
  await reset();
  const result = await sweepExpiredOpportunities({ now: Date.parse(now), store });
  assert.deepEqual(result, {
    now, scanned: 0, open: 0, closed: 0, newlyArchived: 0, reopened: 0,
    archiveExpired: 0, archiveDelisted: 0, archiveTotal: 0,
  });
});

test("invalid opportunity JSON is skipped without crashing or archiving", async () => {
  await reset();
  const A = item("A");
  const B = item("B", { deadline: "2020-01-01" });
  await live(A);
  await live(B);
  await store.run("INSERT INTO opportunities(id,source,program_id,data) VALUES (?,?,?,?)", "BAD", source, null, "{not json");

  const result = await sweepExpiredOpportunities({ now, store });
  assert.deepEqual(result, {
    now, scanned: 3, open: 1, closed: 1, newlyArchived: 1, reopened: 0,
    archiveExpired: 1, archiveDelisted: 0, archiveTotal: 1,
  });

  const bad = await store.all("SELECT id,data FROM opportunities WHERE id='BAD'");
  assert.equal(bad.length, 1);
  assert.equal(bad[0].data, "{not json");
  assert.deepEqual(await store.all("SELECT id FROM opportunity_archive WHERE id='BAD'"), []);
});
