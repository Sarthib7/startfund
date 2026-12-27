import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { staleCurated } from "../lib/curated-freshness";

test("exact 90-day boundary is fresh and 91 days is stale", () => {
  const inputs = {
    curatedPrograms: [{ id: "exact", verifiedAt: "2026-12-27", source: "Official program links" }],
  };
  assert.deepEqual(staleCurated("2027-03-27", 90, inputs), []);
  // Date-only entries use UTC midnight, so the rest of the 90th day is still fresh.
  assert.deepEqual(staleCurated("2027-03-27T23:59:59.999Z", 90, inputs), []);
  assert.deepEqual(staleCurated("2027-03-28", 90, inputs), [
    {
      id: "exact",
      kind: "curated-program",
      source: "Official program links",
      checkedAt: "2026-12-27",
      ageDays: 91,
      stale: true,
      reason: "stale",
    },
  ]);
  assert.equal(staleCurated("2027-03-28T00:00:00.000Z", 90, inputs)[0].ageDays, 91);
});

test("missing and invalid check dates are stale", () => {
  const entries = staleCurated("2026-12-27", 90, {
    governmentPrograms: [
      { id: "undated", source: "Government program links" },
      { id: "empty", verifiedAt: "", source: "Government program links" },
      { id: "invalid", verifiedAt: "2026-02-31", source: "Government program links" },
      { id: "bad-text", verifiedAt: "not a date", source: "Government program links" },
    ],
  });
  assert.deepEqual(
    entries.map((entry) => [entry.id, entry.checkedAt, entry.ageDays, entry.stale, entry.reason]),
    [
      ["undated", null, null, true, "missing-date"],
      ["empty", null, null, true, "missing-date"],
      ["invalid", "2026-02-31", null, true, "invalid-date"],
      ["bad-text", "not a date", null, true, "invalid-date"],
    ],
  );
});

test("curated programs, government programs, accelerators, offers and figures are all covered", () => {
  const asOf = "2027-03-27";
  const entries = staleCurated(asOf, 90, {
    curatedPrograms: [{ id: "curated-old", verifiedAt: "2026-11-27", url: "https://example.com/curated" }],
    governmentPrograms: [{ id: "gov-old", verifiedAt: "2026-11-27", source: "Government program links" }],
    accelerators: [{ id: "acc-old", verifiedAt: "2026-11-27", url: "https://example.com/acc" }],
    programOffers: {
      old: [
        { checked: "2026-11-27", url: "https://example.com/offer-old" },
        { checked: "2026-12-27", url: "https://example.com/offer-fresh" },
      ],
      fresh: [{ checked: "2026-12-27", url: "https://example.com/fresh" }],
    },
    publishedFigures: [
      { funderId: "oldfund", checked: "2026-11-27", url: "https://example.com/figure-old" },
      { funderId: "freshfund", checked: "2026-12-27", url: "https://example.com/figure-fresh" },
    ],
  });
  assert.deepEqual([...new Set(entries.map((entry) => entry.kind))].sort(), [
    "accelerator",
    "curated-program",
    "government-program",
    "program-offer",
    "published-figure",
  ]);
  assert.deepEqual(
    entries.map((entry) => [entry.id, entry.source, entry.checkedAt, entry.ageDays, entry.stale, entry.reason]),
    [
      ["curated-old", "https://example.com/curated", "2026-11-27", 120, true, "stale"],
      ["gov-old", "Government program links", "2026-11-27", 120, true, "stale"],
      ["acc-old", "https://example.com/acc", "2026-11-27", 120, true, "stale"],
      ["old#1", "https://example.com/offer-old", "2026-11-27", 120, true, "stale"],
      ["oldfund#1", "https://example.com/figure-old", "2026-11-27", 120, true, "stale"],
    ],
  );
  for (const entry of entries) {
    assert.deepEqual(Object.keys(entry).sort(), ["ageDays", "checkedAt", "id", "kind", "reason", "source", "stale"]);
  }
  const undated = staleCurated(asOf, 90, { publishedFigures: [{ funderId: "no-date", url: "https://example.com" }] });
  assert.deepEqual(undated.map((entry) => [entry.id, entry.reason, entry.checkedAt]), [["no-date#1", "missing-date", null]]);
});

const libDir = resolve(dirname(fileURLToPath(import.meta.url)), "../lib");
function localImports(file: string): string[] {
  const source = readFileSync(file, "utf8");
  return [...source.matchAll(/(?:from|import)\s*\(?["'](\.[^"']+)["']/g)]
    .map((match) => resolve(dirname(file), match[1]))
    .flatMap((base) => ["", ".ts", ".tsx", "/index.ts", "/index.tsx"].map((ext) => base + ext))
    .filter((candidate) => existsSync(candidate));
}
function findCycle(file: string, stack: string[] = [], done = new Set<string>()): string[] | null {
  const at = stack.indexOf(file);
  if (at !== -1) return [...stack.slice(at), file];
  if (done.has(file)) return null;
  stack.push(file);
  for (const next of localImports(file)) {
    const cycle = findCycle(next, stack, done);
    if (cycle) return cycle;
  }
  stack.pop();
  done.add(file);
  return null;
}

test("the freshness helper has no import cycle", () => {
  const entry = resolve(libDir, "curated-freshness.ts");
  assert.equal(findCycle(entry), null);
  // The row builders may depend on program-offers, but never back on the freshness helper.
  for (const name of ["programs.ts", "government-programs.ts", "program-offers.ts", "published-figures.ts"]) {
    const source = readFileSync(resolve(libDir, name), "utf8");
    assert.doesNotMatch(source, /curated-freshness/, name);
  }
});
