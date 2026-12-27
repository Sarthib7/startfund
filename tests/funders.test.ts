import assert from "node:assert/strict";
import test from "node:test";
import { db } from "../lib/database";
import { listFunders, matchIapdHit, parseIapdSearch, syncFunders, funderSeeds } from "../lib/funders";
import { agentUpdates, catalog } from "../lib/store";
import { sources } from "../lib/sources";
import { factSources } from "../lib/facts";

const hit = (name: string, crd: string, scope: string, disclosure = "N", country = "United States", city = "MENLO PARK") => ({
  _source: {
    firm_source_id: crd, firm_name: name, firm_other_names: [name],
    firm_ia_sec_number: "114985", firm_ia_full_sec_number: "801-114985",
    firm_ia_scope: scope, firm_ia_disclosure_fl: disclosure, firm_branches_count: 2,
    firm_ia_address_details: JSON.stringify({ officeAddress: { street1: "1 MAIN ST", city, country, postalCode: "94025" } }),
  },
});
const iapdPayload = (hits: ReturnType<typeof hit>[]) => ({ hits: { total: hits.length, hits } });

test("parseIapdSearch normalizes SEC IAPD firm search hits with office location", () => {
  const rows = parseIapdSearch(iapdPayload([hit("ANDREESSEN HOROWITZ", "160489", "ACTIVE")]));
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.firm_source_id, "160489");
  assert.equal(row.firm_name, "ANDREESSEN HOROWITZ");
  assert.equal(row.firm_ia_scope, "ACTIVE");
  assert.equal(row.firm_ia_disclosure_fl, "N");
  assert.deepEqual(row.office, { city: "MENLO PARK", country: "United States" });
  assert.deepEqual(parseIapdSearch({ hits: { hits: [{ _source: { firm_name: "BROKEN" } }] } }), []);
});

test("matchIapdHit requires a name match and prefers the active registration", () => {
  const lookalikes = parseIapdSearch(iapdPayload([
    hit("ACCEL-KKR", "156498", "ACTIVE"),
    hit("ACCELFOODS PARTNERS, LLC", "287611", "ACTIVE"),
  ]));
  assert.equal(matchIapdHit(lookalikes, /^accel partners management/), null);
  const both = parseIapdSearch(iapdPayload([
    hit("ANTLER CAPITAL PARTNERS LLP", "298123", "INACTIVE"),
    hit("ANTLER INNOVATION US LLC", "315775", "ACTIVE"),
  ]));
  assert.equal(matchIapdHit(both, /^antler/)?.firm_source_id, "315775");
});

const clean = async () => {
  const store = await db();
  const at = new Date().toISOString();
  await store.batch([
    { sql: "DELETE FROM funders" }, { sql: "DELETE FROM signals" }, { sql: "DELETE FROM signal_events" },
    { sql: "DELETE FROM sources" }, { sql: "DELETE FROM fact_runs" },
  ]);
  await Promise.all((Object.keys(sources) as (keyof typeof sources)[]).map((name) =>
    store.run("INSERT INTO sources VALUES (?,?,?)", name, at, "[]")));
  await Promise.all((Object.keys(factSources) as (keyof typeof factSources)[]).map((name) =>
    store.run("INSERT INTO fact_runs VALUES (?,?)", name, at)));
};

const mockFetch = (t: import("node:test").TestContext, state: { scope: string; failIapd?: boolean }) =>
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("api.adviserinfo.sec.gov")) {
      if (state.failIapd) throw new Error("IAPD down");
      return Response.json(iapdPayload([hit("SEQUOIA CAPITAL OPERATIONS, LLC", "157373", state.scope)]));
    }
    return new Response(null, { status: 200 });
  });

test("syncFunders imports the directory quietly, caches lookups, and journals status changes", async (t) => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const t0 = Date.UTC(2026, 10, 29, 6);
  await clean();
  const state = { scope: "ACTIVE" };
  mockFetch(t, state);

  const first = await syncFunders(() => t0, { paceMs: 0 });
  assert.equal(first.checked, funderSeeds.length);
  assert.deepEqual(first.warnings, []);
  assert.equal((await store.all("SELECT count(*) AS n FROM funders"))[0].n, funderSeeds.length);
  assert.equal((await store.all("SELECT count(*) AS n FROM signals"))[0].n, 0);

  const sequoia = (await listFunders({ region: "US", topic: "fintech" })).find((f) => f.id === "sequoia");
  assert.ok(sequoia);
  assert.equal(sequoia.name, "Sequoia Capital");
  assert.equal(sequoia.status, "Active");
  assert.equal(sequoia.registration?.crd, "157373");
  assert.equal(sequoia.registration?.scope, "ACTIVE");
  assert.equal(sequoia.registration?.disclosureFlag, false);
  assert.equal(sequoia.registration?.url, "https://adviserinfo.sec.gov/firm/summary/157373");
  assert.deepEqual(sequoia.hq, { country: "US", city: "Menlo Park" });
  assert.ok(sequoia.markets.includes("CN"));
  assert.equal(sequoia.linkLive, true);

  const german = await listFunders({ region: "DE" });
  assert.ok(german.some((f) => f.id === "htgf"));
  assert.ok(german.some((f) => f.id === "cherry-ventures"));
  assert.ok(german.some((f) => f.id === "hv-capital"));
  assert.ok(german.some((f) => f.id === "exist-gruenderstipendium"));
  const hongKong = await listFunders({ region: "HK" });
  assert.ok(hongKong.some((f) => f.id === "hillhouse" || f.id === "hongshan"));
  assert.ok(hongKong.some((f) => f.id === "gobi-partners"));
  assert.ok(hongKong.some((f) => f.id === "cyberport-ccmf"));
  const china = await listFunders({ region: "CN" });
  assert.ok(china.some((f) => f.id === "zhenfund"));
  assert.ok(china.some((f) => f.id === "miracleplus"));
  assert.ok((await listFunders({ kind: "Accelerator" })).every((f) => f.kind === "Accelerator"));
  assert.ok((await listFunders({ status: "Active" })).length > 0);

  const grants = await listFunders({ kind: "Grant" });
  assert.ok(grants.length >= 14);
  assert.ok(grants.every((f) => f.kind === "Grant"));
  const nsf = grants.find((f) => f.id === "nsf-sbir");
  assert.match(nsf?.terms ?? "", /305,000/);
  const eic = grants.find((f) => f.id === "eic-accelerator");
  assert.match(eic?.awarded ?? "", /10\.1B/);
  assert.ok(eic?.markets.includes("DE"));
  const smart = grants.find((f) => f.id === "innovate-uk-smart");
  assert.equal(smart?.status, "Inactive");
  assert.match(smart?.evidence.map((e) => e.title).join(" ") ?? "", /Closure note/);
  const ggvRow = (await listFunders({ status: "Inactive" })).find((f) => f.id === "ggv");
  assert.ok(ggvRow);

  const cached = await syncFunders(() => t0 + 3600_000, { paceMs: 0 });
  assert.equal(cached.checked, 0);

  state.scope = "INACTIVE";
  const flipped = await syncFunders(() => t0 + 73 * 3600_000, { paceMs: 0 });
  assert.equal(flipped.checked, funderSeeds.length);
  const rows = await store.all("SELECT data FROM signals");
  assert.equal(rows.length, 1);
  const signal = JSON.parse(String(rows[0].data));
  assert.equal(signal.kind, "Funder status changed");
  assert.match(signal.title, /Sequoia Capital registration status/);
  assert.equal(signal.source, "Funder directory");
  assert.ok(signal.countries.includes("US"));
  const types = (await agentUpdates(0, 50)).events.map((event) => event.type);
  assert.deepEqual(types, ["funder.status_changed"]);
  // A lapsed registration marks Unknown, never Inactive: it does not prove the firm stopped operating.
  const lapsed = (await listFunders({ status: "Unknown" })).find((f) => f.id === "sequoia");
  assert.ok(lapsed);
  assert.equal(lapsed.registration?.scope, "INACTIVE");

  await store.run("DELETE FROM funders WHERE id=?", "pear");
  await syncFunders(() => t0 + 74 * 3600_000, { paceMs: 0 });
  const added = await store.all("SELECT data FROM signals WHERE id LIKE 'funder-pear-%'");
  assert.equal(added.length, 1);
  assert.match(String(added[0].data), /Funder newly tracked/);
});

test("syncFunders keeps prior rows and reports a warning when SEC IAPD is unavailable", async (t) => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const t0 = Date.UTC(2026, 10, 29, 6);
  await clean();
  const state = { scope: "ACTIVE", failIapd: false };
  mockFetch(t, state);
  await syncFunders(() => t0, { paceMs: 0 });
  state.failIapd = true;
  const second = await syncFunders(() => t0 + 96 * 3600_000, { paceMs: 0 });
  assert.ok(second.warnings.some((warning) => /SEC IAPD lookup unavailable/.test(warning)));
  const sequoia = (await listFunders()).find((f) => f.id === "sequoia");
  assert.equal(sequoia?.registration?.scope, "ACTIVE");
  assert.equal((await store.all("SELECT count(*) AS n FROM funders"))[0].n, funderSeeds.length);
});

test("syncFunders stops asking a registry that is down, and stops in time with the oldest checks done first", async (t) => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const t0 = Date.UTC(2026, 10, 29, 6);
  await clean();
  const asked: string[] = [];
  let down = false;
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    if (!String(input).includes("api.adviserinfo.sec.gov")) return new Response(null, { status: 200 });
    if (down) throw new Error("IAPD down");
    return Response.json(iapdPayload([]));
  });
  await syncFunders(() => t0, { paceMs: 0, budgetMs: 0 });
  assert.equal((await store.all("SELECT count(*) AS n FROM funders"))[0].n, funderSeeds.length, "the first import isn't cut short");
  const late = funderSeeds.filter((seed) => !seed.iapd).at(-1)!;
  await store.run("UPDATE funders SET data=json_set(data,'$.checkedAt','2026-01-01T00:00:00.000Z') WHERE id=?", late.id);
  asked.length = 0;
  assert.deepEqual(await syncFunders(() => t0 + 96 * 3600_000, { paceMs: 0, budgetMs: 0 }), { checked: 0, changed: 0, warnings: [] });
  assert.equal(asked.length,0);
  down = true;
  const second = await syncFunders(() => t0 + 96 * 3600_000, { paceMs: 0 });
  assert.equal(asked[0], late.url, "the funder that waited longest comes first");
  assert.equal(asked.filter((url) => url.includes("adviserinfo")).length, 3);
  assert.equal(second.warnings.length, funderSeeds.filter((seed) => seed.iapd).length, "every funder left alone is still reported");
  assert.equal(second.checked, funderSeeds.filter((seed) => !seed.iapd).length);
});

test("the catalog response carries the funder directory with term filtering", async (t) => {
  process.env.RADAR_DB_PATH = ":memory:";
  const store = await db();
  const t0 = Date.UTC(2026, 10, 29, 6);
  await clean();
  mockFetch(t, { scope: "ACTIVE" });
  await syncFunders(() => t0, { paceMs: 0 });
  const all = await catalog({ limit: 60 });
  assert.ok(all.funders.length > 20);
  const climate = await catalog({ q: "climate", limit: 60 });
  assert.ok(climate.funders.length > 0);
  assert.ok(climate.funders.every((f) =>
    [f.name, f.kind, ...f.focusTopics].join(" ").toLowerCase().includes("climate") ||
    f.focusTopics.some((topic) => topic.includes("climate"))));
  const none = await catalog({ q: "nonexistentzzz", limit: 60 });
  assert.equal(none.funders.length, 0);
});
