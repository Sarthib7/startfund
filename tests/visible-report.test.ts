import test from "node:test";
import assert from "node:assert/strict";
import type { FundingReport, ReportMatch } from "../lib/funding-report";
import type { TrackRecord } from "../lib/track-record";
import { visibleReport } from "../lib/visibility";

const trackRecord = {
  status: "insufficient", score: null, percentile: null, band: null,
  capitalDeployed: null, awardCount: null, investmentCount: null, outcomes: null,
  recency: null, commitments: null,
  coverage: { records: 0, datedRecords: 0, window: null, identifierMapped: false },
} satisfies TrackRecord;

function match(id: string, currency: string, high: number): ReportMatch {
  return {
    id, title: `Match ${id}`, source: "grants.gov", url: `https://example.com/${id}`, kind: "Grant",
    score: 80, reason: "sector fit", trackRecord,
    amount: { currency, low: null, high, url: `https://example.com/${id}`, note: "published" },
  };
}

function fullReport(): FundingReport {
  const routes = ["accelerators", "grants", "venture"].map((id, r) => ({
    id, label: id,
    matches: [0, 1, 2, 3].map(i => match(`${id}-${i}`, i % 2 ? "USD" : "EUR", (r + 1) * 1000 + i)),
    ranges: [],
  }));
  return {
    generatedAt: "2026-12-23T00:00:00.000Z",
    profile: { stage: "Seed", sector: "fintech", region: "US" },
    routes,
    totals: { publishedHighByCurrency: { USD: 99999, EUR: 99999 }, matched: 12 },
    coverage: { sourcesConsulted: [], warnings: [], stale: false },
    citations: [],
    disclaimer: "test",
  };
}

test("paid plans get the full report object unchanged", () => {
  const full = fullReport();
  assert.equal(visibleReport(full, "Pro"), full);
  assert.equal(visibleReport(full, "Premium"), full);
});

test("Free plan truncates matches round-robin, counts locked, and recomputes totals and ranges from visible matches only", t => {
  const oldLimit = process.env.FREE_VISIBLE_OPPORTUNITIES;
  process.env.FREE_VISIBLE_OPPORTUNITIES = "2";
  t.after(() => { if (oldLimit === undefined) delete process.env.FREE_VISIBLE_OPPORTUNITIES; else process.env.FREE_VISIBLE_OPPORTUNITIES = oldLimit; });

  const gated = visibleReport(fullReport(), "Free");
  const visibleIds = gated.routes.flatMap(route => route.matches.map(m => m.id));
  assert.deepEqual(visibleIds, ["accelerators-0", "grants-0"]);
  assert.equal(gated.totals.matched, 2);
  assert.equal(gated.totals.locked, 7);
  // totals recomputed from the two visible EUR matches, not the leaked full-report values
  assert.deepEqual(gated.totals.publishedHighByCurrency, { EUR: 2000 });
  // ranges recomputed per route from visible matches; empty route gets no ranges
  assert.equal(gated.routes[2]!.matches.length, 0);
  assert.equal(gated.routes[2]!.ranges.length, 0);
  assert.equal(gated.routes[1]!.ranges.length, 1);
  assert.equal(gated.routes[1]!.ranges[0]!.currency, "EUR");
  // no locked match data survives anywhere in routes
  const serialized = JSON.stringify(gated.routes);
  for (const id of ["venture-0", "accelerators-1", "grants-1", "venture-2"])
    assert.ok(!serialized.includes(id), `locked match ${id} leaked into routes`);
});
