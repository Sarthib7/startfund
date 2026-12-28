import { catalogRegions, type CatalogInput } from "./catalog-input";
import { kinds, type Opportunity, type Profile } from "./domain";
import { factSources } from "./facts";
import { projectFunders } from "./funders";
import { formatMoney } from "./match-copy";
import { funderOffers } from "./offers";
import { moneyList, potential, type Potential, type PotentialItem } from "./potential";
import { projectCheck, projectDisclaimer } from "./project-check";
import { sources } from "./sources";
import { catalog, completedRadar } from "./store";
import { withTrackRecords, type TrackRecord } from "./track-record";

// One report capability behind the site, the agent tools and the MCP bridge.
// The report only quotes amounts that a source publishes. It never converts or
// estimates them, and a missing amount stays null with the range basis saying
// which sources did publish a figure. Ranges and totals never add amounts. Only
// `potential` does, within one currency and by the rules in lib/potential.ts. Ranked matches and range logic come from
// projectCheck; opportunity and evidence collection comes from catalog and the
// cached radar scan.

export type ReportAmount = {
  currency: string;
  low: number | null;
  high: number;
  url: string;
  note: string;
};

export type ReportMatch = {
  id: string;
  title: string;
  source: string;
  url: string;
  kind: string;
  score: number;
  amount: ReportAmount | null;
  reason: string;
  trackRecord: TrackRecord;
};

export type ReportRange = {
  currency: string;
  low: number | null;
  high: number;
  sampleSize: number;
  confidence: "Low" | "Moderate";
  basis: string;
};

export type ReportRoute = {
  id: string;
  label: string;
  matches: ReportMatch[];
  ranges: ReportRange[];
};

export type ReportCitation = {
  title: string;
  url: string;
  source: string;
  observedAt?: string;
};

export type FundingReport = {
  generatedAt: string;
  profile: { stage: string; sector: string; region: string };
  routes: ReportRoute[];
  // What the company could apply for, the same result as in the app and in recommend.
  potential?: Potential;
  totals: { publishedHighByCurrency: Record<string, number>; matched: number; locked?: number };
  coverage: { sourcesConsulted: string[]; warnings: string[]; stale: boolean };
  citations: ReportCitation[];
  disclaimer: string;
};

export type FundingReportInput = {
  profile: Profile;
  query?: string;
  kind?: string;
  region?: string;
};

export const reportDisclaimer = `${projectDisclaimer} Totals show the highest single published amount per currency. The amount a company could apply for adds published amounts in one currency: each grant once, one accelerator and one investor. It is not a forecast, and no company gets all of it. Currencies are never converted or added together, and a missing amount stays null.`;

const radarFreshMs = 5 * 60 * 1000;

const httpsUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
};

const sourceOf = (
  id: string,
  url: string,
  sourcesById: Map<string, string>,
  funderIds: Set<string>,
  funderUrls: Set<string>,
) => sourcesById.get(id) ?? (funderIds.has(id) || funderUrls.has(url) ? "Funder directory" : "Startfund catalog");

export async function fundingReport(
  input: FundingReportInput,
  now = Date.now(),
): Promise<FundingReport> {
  const { profile } = input;
  const query = input.query?.trim() || undefined;
  const kind = kinds.find((value) => value === input.kind);
  const region = catalogRegions.find((value) => value === input.region);
  const filters: CatalogInput = {
    ...(query ? { q: query } : {}),
    ...(kind ? { kind } : {}),
    ...(region ? { region } : {}),
    limit: 60,
  };
  const [found, radar, funders, offers] = await Promise.all([
    catalog(filters),
    completedRadar(profile, "report"),
    projectFunders(),
    funderOffers(),
  ]);

  const warnings = [...new Set([...found.warnings, ...radar.warnings])];
  if (input.kind && !kind) warnings.push(`Ignored unknown kind filter "${input.kind}".`);
  if (input.region && !region) warnings.push(`Ignored unknown region filter "${input.region}".`);

  const available = new Map<string, Opportunity>();
  for (const row of [...found.opportunities, ...radar.matches]) {
    if (!available.has(row.id)) available.set(row.id, row);
  }
  const opportunities = [...available.values()];
  const check = projectCheck(profile, opportunities, funders, now);

  const sourcesById = new Map(opportunities.map((row) => [row.id, row.source]));
  const observedByUrl = new Map<string, string>();
  for (const row of opportunities) {
    const observed = row.postedAt ?? row.fetchedAt;
    if (observed && !observedByUrl.has(row.url)) observedByUrl.set(row.url, observed);
  }
  const funderIds = new Set(funders.map((funder) => funder.id));
  const funderUrls = new Set(funders.map((funder) => funder.url));
  for (const funder of funders) {
    const observed = funder.fetchedAt || funder.checkedAt;
    if (observed && !observedByUrl.has(funder.url)) observedByUrl.set(funder.url, observed);
  }

  const subjects = new Map(opportunities.map(({id,programId}) => [id,{id,programId}]));
  const records = new Map((await withTrackRecords(check.routes.flatMap(route => route.matches.map(match =>
    subjects.get(match.id) ?? {id:match.id})))).map(({id,trackRecord}) => [id,trackRecord]));
  const routes: ReportRoute[] = check.routes.map((route) => ({
    id: route.id,
    label: route.label,
    matches: route.matches.map((match) => ({
      id: match.id,
      title: match.name,
      source: sourceOf(match.id, match.url, sourcesById, funderIds, funderUrls),
      url: match.url,
      kind: match.kind,
      score: match.score,
      amount: match.amount
        ? { currency: match.amount.currency, low: match.amount.low, high: match.amount.high, url: match.amount.url, note: match.amount.note }
        : null,
      reason: match.reason,
      trackRecord: records.get(match.id)!,
    })),
    ranges: route.ranges.map((range) => ({ ...range })),
  }));

  const citations: ReportCitation[] = [];
  const cited = new Set<string>();
  const cite = (title: string, url: string, source: string) => {
    const safe = httpsUrl(url);
    if (!safe || cited.has(safe)) return;
    cited.add(safe);
    const observedAt = observedByUrl.get(url) ?? (safe === url ? undefined : observedByUrl.get(safe));
    citations.push({ title, url: safe, source, ...(observedAt ? { observedAt } : {}) });
  };
  for (const route of routes) for (const match of route.matches) cite(match.title, match.url, match.source);
  for (const fact of radar.evidence ?? []) cite(fact.title, fact.url, fact.source);

  const publishedHighByCurrency: Record<string, number> = {};
  for (const route of routes) {
    for (const match of route.matches) {
      if (!match.amount) continue;
      const { currency, high } = match.amount;
      publishedHighByCurrency[currency] = Math.max(publishedHighByCurrency[currency] ?? 0, high);
    }
  }
  const matched = routes.reduce((total, route) => total + route.matches.length, 0);
  const scannedAt = Date.parse(radar.scannedAt);
  const stale =
    !Number.isFinite(scannedAt) ||
    now - scannedAt > radarFreshMs ||
    warnings.some((warning) => /cached|unavailable|busy|stale/i.test(warning));

  return {
    generatedAt: new Date(now).toISOString(),
    profile: { stage: profile.stage, sector: profile.sector, region: check.fit.region },
    potential: potential({ profile, matches: radar.matches, funders, offers, now }),
    routes,
    totals: { publishedHighByCurrency, matched },
    coverage: {
      sourcesConsulted: [...new Set([...Object.keys(sources), ...Object.keys(factSources), "Funder directory",
        ...routes.flatMap(route=>route.matches.flatMap(match=>match.trackRecord.coverage.citations?.map(row=>row.source)??[]))])],
      warnings,
      stale,
    },
    citations,
    disclaimer: reportDisclaimer,
  };
}

const number = (value: number) => new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(value);

// Untrusted listing/suggestion text must not break out of Markdown link, list
// or HTML syntax: escape HTML first, collapse newlines, and build every link
// through mdLink so labels and URLs are both safe (audit SSRF #4).
const htmlEscapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (ch) => htmlEscapes[ch] ?? ch);
const mdText = (value: string) => escapeHtml(value).replace(/[\r\n]+/g, " ");
const mdLabel = (value: string) => mdText(value).replace(/[\[\]\\]/g, "\\$&");
const mdUrl = (value: string): string | null => {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
  } catch {
    return null;
  }
  return value.replace(/[\s()<>\[\]\\"'`]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
};
const mdLink = (label: string, url: string) => {
  const safe = mdUrl(url);
  return safe === null ? mdLabel(label) : `[${mdLabel(label)}](${safe})`;
};

const amountLabel = (amount: ReportAmount) => {
  const currency = mdText(amount.currency);
  if (amount.low === null) return `${currency} ${number(amount.high)} published high`;
  if (amount.low === amount.high) return `${currency} ${number(amount.high)} published`;
  return `${currency} ${number(amount.low)} to ${number(amount.high)} published range`;
};

const rangeLabel = (range: ReportRange) => {
  const floor = range.low === null ? "unknown floor" : number(range.low);
  return `${mdText(range.currency)} ${floor} to ${number(range.high)} from ${range.sampleSize} ${
    range.sampleSize === 1 ? "source" : "sources"
  }, ${range.confidence.toLowerCase()} confidence. ${mdText(range.basis)}`;
};

const potentialLabels = { grants: "Grants", accelerator: "One accelerator", investor: "A first investor" };

function potentialLines(result: Potential): string[] {
  const item = ({ name, url, quote, counted, currency, why }: PotentialItem) =>
    `  - ${mdLink(name, url)}: ${counted ? `${formatMoney(counted, currency)}. ` : ""}${mdText(why)}.${quote ? ` Source text: "${mdText(quote)}"` : ""}`;
  const hidden = (locked?: number) => (locked ? [`  - ${locked} more on a paid plan.`] : []);
  return [
    "## What you could apply for",
    "",
    mdText(result.summary),
    "",
    ...result.parts.filter((part) => part.count).flatMap((part) => [
      `- ${potentialLabels[part.id]}: ${moneyList([...(part.total ? [{ currency: result.main!.currency, total: part.total }] : []), ...part.others])}`,
      ...part.items.map(item),
      ...hidden(part.locked),
    ]),
    ...(result.credits.count
      ? [`- Free credits, not in the total: ${moneyList(result.credits.totals)}`, ...result.credits.items.map(item), ...hidden(result.credits.locked)]
      : []),
    ...(result.main || result.credits.count ? [""] : []),
  ];
}

export function renderReportMarkdown(report: FundingReport): string {
  const lines: string[] = [
    "# Funding report",
    "",
    `Generated ${report.generatedAt}. Stage: ${mdText(report.profile.stage)}. Sector: ${mdText(report.profile.sector)}. Region: ${mdText(report.profile.region)}.`,
    "",
    `> ${mdText(report.disclaimer)}`,
    "",
    ...(report.potential ? potentialLines(report.potential) : []),
  ];
  for (const route of report.routes) {
    lines.push(`## ${mdText(route.label)}`, "");
    if (!route.matches.length) lines.push("No shortlisted source for this route.", "");
    for (const match of route.matches) {
      const amount = match.amount ? amountLabel(match.amount) : "no published amount";
      lines.push(`- ${mdLink(match.title, match.url)}: ${mdText(match.kind)}, ${mdText(match.source)}, score ${match.score}, ${amount}.`);
      lines.push(`  - ${mdText(match.reason)}`);
      const {coverage,capitalDeployed,awardCount,investmentCount,outcomes,recency,commitments}=match.trackRecord;
      const cites=(m:NonNullable<TrackRecord["recency"]>["citations"])=>
        m.map(c=>`${mdLink(c.label?`${c.source} · ${c.label}`:c.source,c.url)} (as of ${mdText(c.asOf)})`).join(", ");
      const {score,band}=match.trackRecord;
      lines.push(score==null||!band?"  - Track record: insufficient evidence; no score.":
        `  - Deployment evidence score: ${score}/100; evidence band ${Math.round(band.low)}–${Math.round(band.high)}. Not a fit or success score.`);
      if(coverage.citations?.length)lines.push(`  - Sample coverage: ${coverage.records} records, ${coverage.datedRecords} dated — ${cites(coverage.citations)}.`);
      lines.push(`  - Capital deployed: ${capitalDeployed?.map(m=>`${mdText(m.value.currency)} ${number(m.value.amount)}${m.basis?` (${mdText(m.basis)})`:""} — ${cites(m.citations)}`).join("; ")??"unknown"}.`);
      lines.push(`  - Observed awards: ${awardCount?`${awardCount.value} · ${mdText(awardCount.basis??"in sample")} — ${cites(awardCount.citations)}`:"unknown"}.`);
      lines.push(`  - Investments: ${investmentCount?`${investmentCount.value} in sample — ${cites(investmentCount.citations)}`:"unknown"}.`);
      lines.push(`  - Portfolio outcomes: ${outcomes?.map(m=>`${mdText(m.value)} — ${cites(m.citations)}`).join("; ")??"unknown"}.`);
      const recencyLabel=recency?.basis==="version-first-fetched"?"Evidence version first fetched":
        recency?.basis==="source-as-of"?"Latest published evidence date":"Latest recorded evidence fetch";
      lines.push(`  - ${recencyLabel}: ${recency?`${mdText(recency.value)} — ${cites(recency.citations)}`:"unknown"}.`);
      for(const m of commitments??[])lines.push(`  - ${mdText(m.basis)} (not disbursed capital): ${mdText(m.value.currency)} ${number(m.value.amount)} — ${cites(m.citations)}.`);
    }
    if (route.matches.length) lines.push("");
    for (const range of route.ranges) lines.push(`- Published range: ${rangeLabel(range)}`);
    if (route.ranges.length) lines.push("");
  }
  const currencies = Object.entries(report.totals.publishedHighByCurrency);
  lines.push(
    "## Totals",
    "",
    `${report.totals.matched} matched ${report.totals.matched === 1 ? "source" : "sources"}.`,
    currencies.length
      ? `Highest published amount per currency (not additive): ${currencies
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([currency, high]) => `${mdText(currency)} ${number(high)}`)
          .join(", ")}.`
      : "No matched source published an amount; the ranges above state why.",
    "",
    "## Coverage",
    "",
    `Sources consulted: ${report.coverage.sourcesConsulted.map(mdText).join(", ")}.`,
    `Data stale: ${report.coverage.stale ? "yes" : "no"}.`,
    ...(report.coverage.warnings.length
      ? ["Warnings:", ...report.coverage.warnings.map((warning) => `- ${mdText(warning)}`)]
      : ["No source warnings reported."]),
    "",
    "## Citations",
    "",
    ...(report.citations.length
      ? report.citations.map(
          (citation) =>
            `- ${mdLink(citation.title, citation.url)}: ${mdText(citation.source)}${
              citation.observedAt ? `, observed ${mdText(citation.observedAt)}` : ""
            }`,
        )
      : ["No citation passed the HTTPS check."]),
    "",
  );
  return lines.join("\n");
}
