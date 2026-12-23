import test from "node:test";
import assert from "node:assert/strict";
import { db } from "../lib/database";
import { sourceRows } from "../lib/store";
import { reopenStatements } from "../lib/archive";
import { sources } from "../lib/sources";
import type { Opportunity } from "../lib/domain";

const source = "Grants.gov";
const item = (id: string, extra: Partial<Opportunity> = {}): Opportunity => ({
  id, title: `Notice ${id}`, kind: "Grant", region: "US", source,
  url: `https://grants.example.test/${id}`, deadline: "2040-12-31",
  amount: null, currency: "USD", eligibility: null,
  fetchedAt: "2026-01-01T00:00:00.000Z", status: "Open", ...extra,
});

test("reopenStatements only unarchives archived items that are current and not Closed", () => {
  const now = "2026-01-01T00:00:00.000Z";
  const current = [item("X"), item("Y", { deadline: "2020-01-01" }), item("Z")];
  const { statements, reopened } = reopenStatements(source, ["X", "Y"], current, now);
  // X is archived, current and Open -> unarchive. Y is archived and current but Closed -> stays.
  // Z is current and Open but never archived -> untouched.
  assert.deepEqual(reopened, ["X"]);
  assert.equal(statements.length, 1);
  assert.match(statements[0].sql, /DELETE FROM opportunity_archive/);
  assert.deepEqual(statements[0].args, ["X", source]);
  // No archived ids -> no statements at all.
  assert.deepEqual(reopenStatements(source, [], current, now), { statements: [], reopened: [] });
});

test("a delisted listing that returns open is unarchived and re-signalled in the same refresh", async t => {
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
  const archiveRows = () => store.all("SELECT id,closeReason,firstSeen FROM opportunity_archive WHERE source=? ORDER BY id", source);
  const liveIds = () => store.all("SELECT id FROM opportunities WHERE source=? ORDER BY id", source);
  const maxSeq = async () => Number((await store.all("SELECT COALESCE(MAX(seq),0) AS seq FROM signal_events"))[0].seq);
  const signalsSince = async (cursor: number, opportunityId: string) =>
    (await store.all("SELECT data FROM signal_events WHERE seq>? AND json_extract(data,'$.opportunityId')=? ORDER BY seq", cursor, opportunityId))
      .map(row => JSON.parse(String(row.data)));

  const A = item("A"), B = item("B");
  await refresh([A, B]);
  assert.deepEqual(await archiveRows(), []);

  // Phase 1: B drops out of the feed and is archived as delisted.
  await refresh([A]);
  const afterDrop = await archiveRows();
  assert.deepEqual(afterDrop.map(r => [r.id, r.closeReason]), [["B", "delisted"]]);

  // Phase 2 (a): B returns, still Open -> archive row gone, B live again, signal journaled.
  const cursor = await maxSeq();
  await refresh([A, B]);
  assert.deepEqual(await archiveRows(), []);
  assert.deepEqual((await liveIds()).map(r => r.id), ["A", "B"]);
  const reopenedSignals = await signalsSince(cursor, "B");
  assert.equal(reopenedSignals.length, 1);
  assert.equal(reopenedSignals[0].kind, "Newly observed");
  assert.equal(reopenedSignals[0].opportunityId, "B");

  // (b) Control: a brand-new item C never in the archive changes nothing there and
  // gets the normal Newly observed signal.
  const C = item("C");
  const beforeNew = await maxSeq();
  const archiveBeforeNew = await archiveRows();
  await refresh([A, B, C]);
  assert.deepEqual(await archiveRows(), archiveBeforeNew);
  const newSignals = await signalsSince(beforeNew, "C");
  assert.equal(newSignals.length, 1);
  assert.equal(newSignals[0].kind, "Newly observed");
  // B stayed current, so it was not re-signalled in this pass.
  assert.deepEqual(await signalsSince(beforeNew, "B"), []);

  // (c) D is archived as delisted, then returns still Closed -> it stays archived.
  const D = item("D");
  await refresh([A, B, C, D]);
  await refresh([A, B, C]);
  assert.deepEqual((await archiveRows()).map(r => r.id), ["D"]);
  const closedD = item("D", { deadline: "2020-01-01", status: "Closed" });
  await refresh([A, B, C, closedD]);
  const stillArchived = await archiveRows();
  assert.deepEqual(stillArchived.map(r => r.id), ["D"]);
  // D is live (expired items stay in opportunities) but the archive keeps it as closed.
  assert.deepEqual((await liveIds()).map(r => r.id), ["A", "B", "C", "D"]);

  // (d) Idempotent: another refresh with the same closed D changes nothing in the archive.
  const archiveBefore = await archiveRows();
  await refresh([A, B, C, closedD]);
  assert.deepEqual(await archiveRows(), archiveBefore);
});
