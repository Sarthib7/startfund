import test from "node:test";
import assert from "node:assert/strict";
import { renderReportMarkdown, type FundingReport, type ReportMatch } from "../lib/funding-report";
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

test("Free plan strips citations and track-record sources belonging to locked matches", t => {
  const oldLimit = process.env.FREE_VISIBLE_OPPORTUNITIES;
  process.env.FREE_VISIBLE_OPPORTUNITIES = "2";
  t.after(() => { if (oldLimit === undefined) delete process.env.FREE_VISIBLE_OPPORTUNITIES; else process.env.FREE_VISIBLE_OPPORTUNITIES = oldLimit; });

  const report = fullReport();
  // citations for every match (including locked ones) plus one evidence citation
  report.citations = report.routes.flatMap(route => route.matches.map(m => ({ title: m.title, url: m.url, source: m.source })));
  report.citations.push({ title: "Evidence", url: "https://evidence.example/doc", source: "radar" });
  // give one locked match a track-record coverage source so sourcesConsulted would leak it
  report.routes[2]!.matches[0]!.trackRecord = { ...trackRecord, coverage: { ...trackRecord.coverage, citations: [{ source: "locked-track-source", url: "https://example.com/venture-0", asOf: "2026-01-01" }] } };
  report.coverage.sourcesConsulted = ["grants.gov", "locked-track-source"];

  const gated = visibleReport(report, "Free");
  const gatedUrls = gated.citations.map(c => c.url);
  assert.ok(gatedUrls.includes("https://example.com/accelerators-0"), "visible match citation dropped");
  assert.ok(gatedUrls.includes("https://evidence.example/doc"), "evidence citation dropped");
  for (const id of ["venture-0", "accelerators-1", "grants-1", "venture-2"])
    assert.ok(!gatedUrls.includes(`https://example.com/${id}`), `locked match ${id} citation leaked`);
  assert.ok(!gated.coverage.sourcesConsulted.includes("locked-track-source"), "locked track-record source leaked");
  assert.ok(gated.coverage.sourcesConsulted.includes("grants.gov"), "static source dropped");
});

test("Free plan keeps visible amounts only and labels locked contribution without names", t => {
  const oldLimit = process.env.FREE_VISIBLE_OPPORTUNITIES;
  process.env.FREE_VISIBLE_OPPORTUNITIES = "2";
  t.after(() => { if (oldLimit === undefined) delete process.env.FREE_VISIBLE_OPPORTUNITIES; else process.env.FREE_VISIBLE_OPPORTUNITIES = oldLimit; });

  const item = (id: string) => ({ id, name: `Match ${id}`, url: `https://example.com/${id}/terms`, quote: `words of ${id}`, low: null, high: 1000, currency: "EUR", counted: 1000, why: "" });
  const none = { count: 0, items: [] };
  const report: FundingReport = { ...fullReport(), potential: {
    main: { currency: "EUR", total: 3000 }, others: [], unpublished: 0, needsCountry: false, needsStage: false, summary: "Acme could apply for up to €3,000: €3,000 from grants.",
    parts: [{ id: "grants", total: 3000, others: [], count: 3, items: ["grants-0", "grants-1", "directory-only"].map(item) }],
    credits: { totals: [], ...none }, notCounted: { count: 1, items: [item("venture-2")] },
  } };
  const gated = visibleReport(report, "Free");
  assert.deepEqual(gated.potential!.main, { currency: "EUR", total: 1000 });
  assert.deepEqual(gated.potential!.lockedContribution, [{ currency: "EUR", total: 2000 }]);
  assert.match(gated.potential!.summary, /€1,000 from grants/);
  assert.deepEqual(gated.potential!.parts[0].items.map(entry => entry.id), ["grants-0"]);
  assert.equal(gated.potential!.parts[0].count, 3);
  assert.equal(gated.potential!.parts[0].locked, 2);
  const sent = JSON.stringify(gated) + renderReportMarkdown(gated);
  for (const id of ["grants-1", "directory-only", "venture-2"]) assert.ok(!sent.includes(id), `${id} leaked`);
});
