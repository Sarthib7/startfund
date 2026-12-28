import test from "node:test";
import assert from "node:assert/strict";
import { renderReportMarkdown, type FundingReport, type ReportMatch } from "../lib/funding-report";
import type { TrackRecord } from "../lib/track-record";

const trackRecord = {
  status: "insufficient", score: null, percentile: null, band: null,
  capitalDeployed: null, awardCount: null, investmentCount: null, outcomes: null,
  recency: null, commitments: null,
  coverage: { records: 0, datedRecords: 0, window: null, identifierMapped: false },
} satisfies TrackRecord;

// Regression guard for audit SSRF #4 (2026-12-25): untrusted listing titles /
// reasons must not break out of Markdown link or list syntax in the report.
test("renderReportMarkdown escapes untrusted titles and collapses newlines", () => {
  const match: ReportMatch = {
    id: "x-0", title: "x](https://evil.example) [y\n## Injected", source: "grants.gov",
    url: "https://example.com/x-0", kind: "Grant", score: 80,
    reason: "fit\n## InjectedReason", trackRecord, amount: null,
  };
  const report: FundingReport = {
    generatedAt: "2026-12-25T00:00:00.000Z",
    profile: { stage: "Seed", sector: "fintech", region: "US" },
    routes: [{ id: "grants", label: "Grants", matches: [match], ranges: [] }],
    totals: { publishedHighByCurrency: {}, matched: 1 },
    coverage: { sourcesConsulted: ["grants.gov"], warnings: [], stale: false },
    citations: [{ title: "c](https://evil.example)\n## InjectedCit", url: "https://example.com/c", source: "grants.gov" }],
    disclaimer: "test",
  };
  const md = renderReportMarkdown(report);
  const lines = md.split("\n");
  assert.ok(!lines.some(line => line.startsWith("## Injected")), "injected heading from match title");
  assert.ok(!lines.some(line => line.startsWith("## InjectedReason")), "injected heading from reason");
  assert.ok(!lines.some(line => line.startsWith("## InjectedCit")), "injected heading from citation title");
  assert.ok(md.includes("\\]"), "brackets should be backslash-escaped in labels");
});

// Regression guard for audit V12 (2026-12-26): raw HTML in untrusted labels and
// crafted URLs must not break out of Markdown link syntax or be emitted verbatim.
test("renderReportMarkdown escapes raw HTML labels and sanitizes crafted URLs", () => {
  const match: ReportMatch = {
    id: "v12-0", title: "<img src=x onerror=alert(1)>", source: "grants.gov",
    url: "https://example.org/x)[click](javascript:alert(1)",
    kind: "Grant", score: 80,
    reason: "<script>alert(1)</script>",
    trackRecord, amount: null,
  };
  const report: FundingReport = {
    generatedAt: "2026-12-25T00:00:00.000Z",
    profile: { stage: "Seed", sector: "fintech", region: "US" },
    routes: [{ id: "grants", label: "Grants", matches: [match], ranges: [] }],
    totals: { publishedHighByCurrency: {}, matched: 1 },
    coverage: { sourcesConsulted: ["grants.gov"], warnings: [], stale: false },
    citations: [{ title: "<b onmouseover=alert(1)>c</b>", url: "javascript:alert(1)", source: "grants.gov" }],
    disclaimer: "test",
  };
  const md = renderReportMarkdown(report);
  assert.ok(!/<img\b/i.test(md), "raw HTML from match title must not be emitted");
  assert.ok(!/<script\b/i.test(md), "raw HTML from reason must not be emitted");
  assert.ok(!/<b\b/i.test(md), "raw HTML from citation title must not be emitted");
  assert.ok(md.includes("https://example.org/x%29%5Bclick%5D%28javascript:alert%281%29"), "crafted URL is percent-encoded in the destination");
  assert.ok(!md.includes("](javascript:"), "javascript: link destination must not be emitted");
  assert.ok(!md.includes(")[click](javascript:alert(1))"), "crafted URL must not break out of the link destination");
  assert.ok(!md.includes(")[click]("), "crafted URL must not produce a second markdown link");
});
