import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { db } from "../lib/database";
import { profileSchema, type Opportunity } from "../lib/domain";
import { fundingReport, renderReportMarkdown } from "../lib/funding-report";
import { POST } from "../app/api/report/route";

process.env.RADAR_DB_PATH = ":memory:";

const now = Date.parse("2026-12-01T12:00:00Z");
const profile = profileSchema.parse({
  name: "Example Ltd", description: "Software for energy efficiency in manufacturing", sector: "Climate software",
  stage: "Pre-seed", needs: ["Grant"], companyCountry: "GB",
});
const grant = (data: Partial<Opportunity> = {}): Opportunity => ({
  id: "grant-a", title: "Climate software energy efficiency demonstration grants", kind: "Grant", region: "UK",
  source: "UK Find a Grant", url: "https://example.com/grant-a", deadline: "2030-12-31", fetchedAt: new Date(now).toISOString(), amount: 200_000,
  awardFloor: 50_000, programFunding: 5_000_000, currency: "GBP", status: "Open",
  eligibility: "UK-based only; small businesses may apply", ...data,
});

// Seed one source so catalog and the radar scan read a listing from storage instead of
// the network. Every other source fails fast through the mocked fetch below.
const seed = async () => {
  const store = await db();
  const at = new Date().toISOString();
  await store.run("INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",
    "UK Find a Grant", at, JSON.stringify([
      grant(),
      grant({ id: "grant-b", title: "Climate software energy efficiency feasibility grants", url: "https://example.com/grant-b",
        amount: null, awardFloor: null }),
    ]));
};
const offline = (t: import("node:test").TestContext) =>
  t.mock.method(globalThis, "fetch", () => { throw new Error("Offline test: the report must read the seeded store"); });

const report = async (t: import("node:test").TestContext) => {
  await seed();
  offline(t);
  return fundingReport({ profile }, now);
};

test("a synthetic profile gets at least one route with cited, credential-free HTTPS sources", async (t) => {
  const result = await report(t);
  const matches = result.routes.flatMap((route) => route.matches);
  assert.ok(matches.length > 0, "at least one route carries matches");
  assert.ok(result.citations.length > 0, "the report cites its sources");
  for (const citation of result.citations) {
    const url = new URL(citation.url);
    assert.equal(url.protocol, "https:");
    assert.equal(url.username, "");
    assert.equal(url.password, "");
  }
  const cited = new Set(result.citations.map((citation) => citation.url));
  for (const match of matches) assert.ok(cited.has(new URL(match.url).href), `${match.id} is cited`);
  assert.equal(result.profile.stage, "Pre-seed");
  assert.equal(result.profile.region, "GB");
  assert.match(result.disclaimer, /not financial advice/);
  assert.equal(typeof result.coverage.stale, "boolean");
  assert.ok(result.coverage.sourcesConsulted.includes("UK Find a Grant"));
});

test("a listing with no published amount reports amount null and never a zero or a guess", async (t) => {
  const result = await report(t);
  const matches = result.routes.flatMap((route) => route.matches);
  const unpublished = matches.find((match) => match.id === "grant-b");
  assert.ok(unpublished, "the listing without a published amount is reported");
  assert.equal(unpublished.amount, null);
  assert.equal(unpublished.trackRecord.status,"insufficient");
  assert.equal(unpublished.trackRecord.capitalDeployed,null);
  assert.equal(unpublished.trackRecord.score,null);
  for (const match of matches) {
    if (!match.amount) continue;
    assert.ok(match.amount.high > 0);
    assert.ok(match.amount.low === null || match.amount.low > 0);
  }
  for (const value of Object.values(result.totals.publishedHighByCurrency)) assert.ok(value > 0);
  assert.ok(result.totals.publishedHighByCurrency.GBP >= 200_000);
  assert.doesNotMatch(renderReportMarkdown(result), /\bGBP 0\b/);
});

test("rendered markdown prints every citation URL in the report", async (t) => {
  const result = await report(t);
  const markdown = renderReportMarkdown(result);
  assert.ok(result.citations.length > 0);
  for (const citation of result.citations) assert.ok(markdown.includes(citation.url), `${citation.url} appears in markdown`);
  assert.match(markdown, /^# Funding report/m);
  assert.match(markdown, /## Citations/);
  assert.match(markdown, /not additive/);
  assert.match(markdown, /Track record: insufficient evidence; no score/);
  assert.match(markdown, /Capital deployed: unknown/);
});

test("the report says what the company could apply for, with the source, and never promises it", async (t) => {
  const result = await report(t);
  assert.deepEqual(result.potential?.main, { currency: "GBP", total: 200_000 });
  const markdown = renderReportMarkdown(result);
  assert.ok(markdown.indexOf("## What you could apply for") < markdown.indexOf("## Totals"));
  assert.ok(markdown.includes(result.potential!.summary));
  assert.match(markdown, /- Grants: £200,000\n  - \[Climate software.*\]\(https:\/\/example\.com\/grant-a\): £200,000\./);
  assert.match(result.disclaimer, /not a forecast/);
  assert.doesNotMatch(result.potential!.summary, /guarantee|will get|will receive/);
});

test("the MCP tool list advertises funding_report requiring profile and the kind enum", async () => {
  const text = await readFile(new URL("../scripts/mcp-protocol.mjs", import.meta.url), "utf8");
  const start = text.indexOf('name:"funding_report"');
  assert.ok(start > 0, "scripts/mcp-protocol.mjs defines funding_report");
  const section = text.slice(start, text.indexOf("const specs=[", start));
  assert.match(text, /"\/api\/report"/, "the tool dispatches to the report route");
  const required = /required:\[([^\]]*)\]/.exec(section);
  assert.ok(required, "the MCP input schema lists required fields");
  const mcpRequired = JSON.parse(`[${required[1]}]`) as string[];
  assert.deepEqual(mcpRequired, ["profile"]);
  assert.match(section, /properties:\{profile,query:/, "the MCP schema mirrors the query field");
  assert.match(section, /"Grant","Tender","Accelerator","VC","Perks","Growth"/, "the MCP schema mirrors the kind enum");
});

test("the HTTP route rejects a missing profile with 400 and a cross-site request with 403", async () => {
  const post = (body: unknown, headers: Record<string, string> = {}) =>
    new Request("http://localhost/api/report", {
      method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
    });
  const missing = await POST(post({}));
  assert.equal(missing.status, 400);
  assert.match(String((await missing.json() as { error?: string }).error), /profile/i);
  const invalidKind = await POST(post({ profile, kind: "Bribe" }));
  assert.equal(invalidKind.status, 400);
  const crossSite = await POST(post({ profile }, { "sec-fetch-site": "cross-site" }));
  assert.equal(crossSite.status, 403);
  const notJson = await POST(new Request("http://localhost/api/report", { method: "POST", body: JSON.stringify({ profile }) }));
  assert.equal(notJson.status, 403);
});
