import { z } from "zod";
import { db, type Statement } from "./database";
import { euCountryCodes, type Opportunity } from "./domain";

// Tracked funder directory: venture capital firms and accelerators, normalized with
// headquarters region, markets served, focus topics, stages and regulator-verified status.
// Registration facts come only from official regulator lookups (SEC IAPD); they are
// operational facts about the adviser entity, not an endorsement or a reputation score.

export type FunderStage = Exclude<import("./domain").Profile["stage"], "Not sure">;
export type FunderStatus = "Active" | "Inactive" | "Unknown";
export type Funder = {
  id: string;
  name: string;
  kind: "VC" | "Accelerator";
  url: string;
  status: FunderStatus;
  hq: { country: string; city?: string } | null;
  markets: string[];
  focusTopics: string[];
  stages: FunderStage[];
  terms?: string;
  registration: {
    authority: "SEC IAPD";
    crd: string;
    secFileNumber: string | null;
    scope: string;
    disclosureFlag: boolean;
    branches: number | null;
    office: { city?: string; country?: string } | null;
    url: string;
  } | null;
  linkLive: boolean | null;
  evidence: { title: string; url: string }[];
  checkedAt: string;
  fetchedAt: string;
};

type Seed = {
  id: string;
  name: string;
  kind: "VC" | "Accelerator";
  url: string;
  hq: { country: string; city: string };
  markets: string[];
  focusTopics: string[];
  stages: FunderStage[];
  terms?: string;
  iapd?: { query: string; expect: RegExp };
  evidence: { title: string; url: string }[];
};

const stages = (...s: FunderStage[]) => s;
const ev = (title: string, url: string) => ({ title, url });

// Markets and focus topics are curated from each firm's official pages (linked under evidence);
// they describe stated focus, not guaranteed investment. Confirm current terms at the source.
export const funderSeeds: Seed[] = [
  // — United States —
  { id: "sequoia", name: "Sequoia Capital", kind: "VC", url: "https://www.sequoiacap.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US", "IN", "IL", "CN"],
    focusTopics: ["software", "AI", "fintech", "healthcare", "consumer", "enterprise"],
    stages: stages("Idea", "Pre-seed", "Seed", "Growth"),
    iapd: { query: "sequoia capital operations", expect: /^sequoia capital operations/ },
    evidence: [ev("Official site", "https://www.sequoiacap.com/")] },
  { id: "a16z", name: "Andreessen Horowitz (a16z)", kind: "VC", url: "https://a16z.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US"],
    focusTopics: ["AI", "software", "crypto", "fintech", "bio", "consumer", "games", "enterprise"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    iapd: { query: "andreessen horowitz", expect: /^andreessen horowitz$/ },
    evidence: [ev("Official site", "https://a16z.com/")] },
  { id: "accel", name: "Accel", kind: "VC", url: "https://www.accel.com/",
    hq: { country: "US", city: "Palo Alto" }, markets: ["US", "GB", "IN", "IL"],
    focusTopics: ["software", "SaaS", "AI", "fintech", "consumer", "security"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    iapd: { query: "accel partners management", expect: /^accel partners management/ },
    evidence: [ev("Official site", "https://www.accel.com/")] },
  { id: "benchmark", name: "Benchmark", kind: "VC", url: "https://www.benchmark.com/",
    hq: { country: "US", city: "Woodside" }, markets: ["US"],
    focusTopics: ["software", "consumer", "marketplaces", "AI", "enterprise"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "benchmark capital holdings", expect: /^benchmark capital holdings/ },
    evidence: [ev("Official site", "https://www.benchmark.com/")] },
  { id: "lightspeed", name: "Lightspeed Venture Partners", kind: "VC", url: "https://lsvp.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US", "IN", "IL", "GB", "SG"],
    focusTopics: ["enterprise", "consumer", "health", "fintech", "AI"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "lightspeed venture partners", expect: /^lightspeed venture partners/ },
    evidence: [ev("Official site", "https://lsvp.com/")] },
  { id: "bessemer", name: "Bessemer Venture Partners", kind: "VC", url: "https://www.bvp.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "IN", "IL", "GB"],
    focusTopics: ["cloud", "SaaS", "healthcare", "fintech", "consumer", "AI"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "bessemer venture partners", expect: /^bessemer venture partners/ },
    evidence: [ev("Official site", "https://www.bvp.com/")] },
  { id: "greylock", name: "Greylock Partners", kind: "VC", url: "https://greylock.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US"],
    focusTopics: ["software", "AI", "consumer", "enterprise", "security"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "greylock partners", expect: /^greylock partners$/ },
    evidence: [ev("Official site", "https://greylock.com/")] },
  { id: "kleiner-perkins", name: "Kleiner Perkins", kind: "VC", url: "https://www.kleinerperkins.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US"],
    focusTopics: ["software", "AI", "climate", "healthcare", "fintech"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "kleiner perkins", expect: /^kleiner perkins$/ },
    evidence: [ev("Official site", "https://www.kleinerperkins.com/")] },
  { id: "insight", name: "Insight Partners", kind: "VC", url: "https://www.insightpartners.com/",
    hq: { country: "US", city: "New York" }, markets: ["US", "IL", "GB"],
    focusTopics: ["software", "SaaS", "AI", "security", "data"],
    stages: stages("Growth"),
    iapd: { query: "insight venture partners", expect: /^insight venture partners/ },
    evidence: [ev("Official site", "https://www.insightpartners.com/")] },
  { id: "pear", name: "Pear VC", kind: "VC", url: "https://pear.vc/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US"],
    focusTopics: ["AI", "enterprise SaaS", "fintech", "health", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://pear.vc/")] },
  { id: "lowercarbon", name: "Lowercarbon Capital", kind: "VC", url: "https://lowercarboncapital.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US"],
    focusTopics: ["climate", "decarbonization", "energy efficiency", "industrial manufacturing"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Official site", "https://lowercarboncapital.com/")] },
  { id: "hcvc", name: "HCVC", kind: "VC", url: "https://www.hcvc.co/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "FR"],
    focusTopics: ["industrial technology", "hardware", "manufacturing", "decarbonization"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.hcvc.co/")] },
  { id: "qed", name: "QED Investors", kind: "VC", url: "https://www.qedinvestors.com/",
    hq: { country: "US", city: "Alexandria" }, markets: ["US", "GB", "IN", "BR", "MX"],
    focusTopics: ["fintech", "embedded finance", "lending", "payments"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "qed investors", expect: /^qed investors/ },
    evidence: [ev("Official site", "https://www.qedinvestors.com/")] },
  { id: "ribbit", name: "Ribbit Capital", kind: "VC", url: "https://ribbitcap.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "GB", "BR", "IN"],
    focusTopics: ["fintech", "payments", "banking", "crypto"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "ribbit capital management", expect: /^ribbit capital/ },
    evidence: [ev("Official site", "https://ribbitcap.com/")] },
  { id: "fin-capital", name: "Fin Capital", kind: "VC", url: "https://www.fin.capital/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US"],
    focusTopics: ["B2B fintech", "embedded finance", "accounting software", "enterprise SaaS"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Official site", "https://www.fin.capital/")] },
  // — United Kingdom & Europe —
  { id: "atomico", name: "Atomico", kind: "VC", url: "https://atomico.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "DE", "FR", "SE", "NL"],
    focusTopics: ["deep tech", "AI", "climate", "software", "consumer"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "atomico management", expect: /^atomico management/ },
    evidence: [ev("Official site", "https://atomico.com/")] },
  { id: "index-ventures", name: "Index Ventures", kind: "VC", url: "https://www.indexventures.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "US", "DE", "FR", "CH"],
    focusTopics: ["software", "AI", "fintech", "consumer", "healthcare"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "index ventures sa", expect: /^index ventures/ },
    evidence: [ev("Official site", "https://www.indexventures.com/")] },
  { id: "balderton", name: "Balderton Capital", kind: "VC", url: "https://www.balderton.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "DE", "FR", "NL", "SE"],
    focusTopics: ["software", "fintech", "health", "climate", "consumer"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "balderton capital", expect: /^balderton capital/ },
    evidence: [ev("Official site", "https://www.balderton.com/")] },
  { id: "northzone", name: "Northzone", kind: "VC", url: "https://www.northzone.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "SE", "NO", "DE", "US"],
    focusTopics: ["software", "consumer", "fintech", "health", "climate"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "northzone management", expect: /^northzone management/ },
    evidence: [ev("Official site", "https://www.northzone.com/")] },
  { id: "earlybird", name: "Earlybird Venture Capital", kind: "VC", url: "https://www.earlybird.com/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "FR", "GB", "AT", "CH"],
    focusTopics: ["deep tech", "software", "healthcare", "climate", "fintech"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    iapd: { query: "earlybird", expect: /^earlybird gmbh/ },
    evidence: [ev("Official site", "https://www.earlybird.com/")] },
  { id: "cherry-ventures", name: "Cherry Ventures", kind: "VC", url: "https://www.cherry.vc/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "NL", "GB", "FR", "SE"],
    focusTopics: ["software", "fintech", "climate", "consumer", "mobility"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "cherry ventures management", expect: /^cherry ventures management/ },
    evidence: [ev("Official site", "https://www.cherry.vc/")] },
  { id: "speedinvest", name: "Speedinvest", kind: "VC", url: "https://www.speedinvest.com/",
    hq: { country: "AT", city: "Vienna" }, markets: ["AT", "DE", "CH", "FR", "GB"],
    focusTopics: ["deep tech", "fintech", "industrial tech", "climate", "health"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "speedinvest", expect: /^speedinvest gmbh/ },
    evidence: [ev("Official site", "https://www.speedinvest.com/")] },
  { id: "project-a", name: "Project A Ventures", kind: "VC", url: "https://www.project-a.vc/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "NL", "GB"],
    focusTopics: ["software", "e-commerce", "fintech", "data infrastructure"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.project-a.vc/")] },
  { id: "htgf", name: "High-Tech Gründerfonds (HTGF)", kind: "VC", url: "https://www.htgf.de/en/",
    hq: { country: "DE", city: "Bonn" }, markets: ["DE"],
    focusTopics: ["deep tech", "industrial tech", "life sciences", "software", "climate"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("About HTGF", "https://www.htgf.de/en/about-us/")] },
  { id: "lakestar", name: "Lakestar", kind: "VC", url: "https://www.lakestar.com/",
    hq: { country: "CH", city: "Zurich" }, markets: ["CH", "DE", "GB", "US"],
    focusTopics: ["software", "AI", "fintech", "healthcare", "deep tech"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://www.lakestar.com/")] },
  // — Asia —
  { id: "hongshan", name: "HongShan (Sequoia China successor)", kind: "VC", url: "https://www.hongshan.com/en",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN", "HK"],
    focusTopics: ["technology", "healthcare", "consumer", "AI", "enterprise"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "hongshan capital advisors", expect: /^hongshan capital advisors/ },
    evidence: [ev("Official site", "https://www.hongshan.com/en")] },
  { id: "hillhouse", name: "Hillhouse Investment", kind: "VC", url: "https://www.hillhouseinvestment.com/",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["CN", "HK", "SG", "JP"],
    focusTopics: ["technology", "healthcare", "consumer", "enterprise", "climate"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "hillhouse investment management", expect: /^hillhouse investment management/ },
    evidence: [ev("Official site", "https://www.hillhouseinvestment.com/")] },
  { id: "east-ventures", name: "East Ventures", kind: "VC", url: "https://east.vc/",
    hq: { country: "JP", city: "Tokyo" }, markets: ["JP", "ID", "SG"],
    focusTopics: ["consumer internet", "SaaS", "fintech", "e-commerce", "health"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://east.vc/")] },
  { id: "ggv", name: "GGV Capital (split 2024 into Granite Asia and Notable Capital)", kind: "VC", url: "https://www.ggvc.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US", "CN", "SG"],
    focusTopics: ["software", "consumer internet", "fintech", "e-commerce"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "ggv capital llc", expect: /^ggv capital llc$/ },
    evidence: [ev("Official site", "https://www.ggvc.com/")] },
  // — Accelerators and global multi-region programs —
  { id: "yc", name: "Y Combinator", kind: "Accelerator", url: "https://www.ycombinator.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "GB", "DE", "IN", "FR", "CA"],
    focusTopics: ["software", "AI", "B2B", "consumer", "fintech", "healthcare", "hard tech"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Official standard deal published on the apply page; verify current terms at source.",
    iapd: { query: "y combinator", expect: /^y combinator/ },
    evidence: [ev("Apply / terms", "https://www.ycombinator.com/apply"), ev("Companies directory", "https://www.ycombinator.com/companies")] },
  { id: "techstars", name: "Techstars", kind: "Accelerator", url: "https://www.techstars.com/",
    hq: { country: "US", city: "New York" }, markets: ["US", "GB", "DE", "FR", "IL", "SG"],
    focusTopics: ["software", "fintech", "health", "climate", "space", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    terms: "Standard investment terms are published per program; verify the current offer at source.",
    iapd: { query: "techstars", expect: /^techstars$/ },
    evidence: [ev("Accelerator directory", "https://www.techstars.com/accelerators")] },
  { id: "antler", name: "Antler", kind: "Accelerator", url: "https://www.antler.co/",
    hq: { country: "SG", city: "Singapore" }, markets: ["SG", "GB", "DE", "US", "IN", "AU", "SE", "NL"],
    focusTopics: ["software", "AI", "fintech", "climate", "health"],
    stages: stages("Idea", "Pre-seed"),
    iapd: { query: "antler innovation us", expect: /^antler innovation us/ },
    evidence: [ev("Official site", "https://www.antler.co/")] },
  { id: "500-global", name: "500 Global", kind: "Accelerator", url: "https://500.co/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "MX", "BR", "SG", "EG", "SA", "KR"],
    focusTopics: ["software", "fintech", "consumer", "e-commerce", "AI"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "500 global", expect: /^500 global$/ },
    evidence: [ev("Official site", "https://500.co/")] },
  { id: "entrepreneur-first", name: "Entrepreneur First", kind: "Accelerator", url: "https://www.joinef.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "FR", "DE", "IN", "SG", "US"],
    focusTopics: ["deep tech", "AI", "software", "climate", "bio"],
    stages: stages("Idea", "Pre-seed"),
    iapd: { query: "entrepreneur first investment manager", expect: /^entrepreneur first investment manager/ },
    evidence: [ev("Official site", "https://www.joinef.com/")] },
  { id: "sosv", name: "SOSV", kind: "Accelerator", url: "https://sosv.com/",
    hq: { country: "US", city: "Princeton" }, markets: ["US", "IE", "HK", "CN", "JP"],
    focusTopics: ["hard tech", "bio", "climate", "hardware", "food tech"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "sosv investments", expect: /^sosv investments/ },
    evidence: [ev("Programs", "https://sosv.com/programs/")] },
  { id: "plug-and-play", name: "Plug and Play Tech Center", kind: "Accelerator", url: "https://www.plugandplaytechcenter.com/",
    hq: { country: "US", city: "Sunnyvale" }, markets: ["US", "DE", "FR", "SG", "JP", "SA"],
    focusTopics: ["fintech", "insurtech", "mobility", "supply chain", "retail", "sustainability"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "plug and play fund management", expect: /^plug and play fund management/ },
    evidence: [ev("Official site", "https://www.plugandplaytechcenter.com/")] },
  { id: "alchemist", name: "Alchemist Accelerator", kind: "Accelerator", url: "https://www.alchemistaccelerator.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US"],
    focusTopics: ["enterprise software", "B2B", "AI", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.alchemistaccelerator.com/")] },
  { id: "station-f", name: "Station F", kind: "Accelerator", url: "https://stationf.co/",
    hq: { country: "FR", city: "Paris" }, markets: ["FR", "GB", "DE"],
    focusTopics: ["software", "AI", "consumer", "climate", "gaming"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://stationf.co/")] },
  { id: "climate-kic", name: "Climate KIC ClimAccelerator", kind: "Accelerator", url: "https://www.climate-kic.org/programmes/climate-entrepreneurship/climaccelerator/",
    hq: { country: "NL", city: "Amsterdam" }, markets: ["NL", "DE", "FR", "GB", "IE"],
    focusTopics: ["climate", "decarbonisation", "clean energy", "resource efficiency"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    evidence: [ev("Program page", "https://www.climate-kic.org/programmes/climate-entrepreneurship/climaccelerator/")] },
  { id: "innoenergy", name: "EIT InnoEnergy", kind: "Accelerator", url: "https://innoenergy.com/startups/",
    hq: { country: "NL", city: "Eindhoven" }, markets: ["NL", "DE", "FR", "ES", "PL", "SE"],
    focusTopics: ["clean energy", "energy efficiency", "industrial decarbonisation", "batteries"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Startup program", "https://innoenergy.com/startups/")] },
];

// — SEC IAPD (api.adviserinfo.sec.gov): free official regulator lookup, no key. —

const iapdRow = z.object({
  firm_source_id: z.string().regex(/^\d+$/),
  firm_name: z.string().min(1),
  firm_other_names: z.array(z.string()).optional(),
  firm_ia_sec_number: z.string().nullish(),
  firm_ia_full_sec_number: z.string().nullish(),
  firm_ia_scope: z.string().nullish(),
  firm_ia_disclosure_fl: z.string().nullish(),
  firm_branches_count: z.number().nullish(),
  firm_ia_address_details: z.string().nullish(),
});
export type IapdHit = z.infer<typeof iapdRow> & { office: { city?: string; country?: string } | null };

export function parseIapdSearch(raw: unknown): IapdHit[] {
  const { hits } = z.object({ hits: z.object({ hits: z.array(z.unknown()) }) }).parse(raw);
  return hits.hits.flatMap((entry) => {
    const { data } = iapdRow.safeParse((entry as { _source?: unknown })?._source);
    if (!data) return [];
    let office: IapdHit["office"] = null;
    try {
      const details = z.object({ officeAddress: z.object({
        city: z.string().optional(), country: z.string().optional(),
      }).optional() }).parse(JSON.parse(data.firm_ia_address_details ?? "{}"));
      office = details.officeAddress
        ? { ...(details.officeAddress.city ? { city: details.officeAddress.city } : {}),
            ...(details.officeAddress.country ? { country: details.officeAddress.country } : {}) }
        : null;
    } catch { office = null; }
    return [{ ...data, office }];
  });
}

const normalize = (value: string) => value.toLowerCase().replace(/\(f\/k\/a [^)]+\)/g, " ")
  .replace(/[^a-z0-9]+/g, " ").trim();

export function matchIapdHit(hits: IapdHit[], expect: RegExp): IapdHit | null {
  const candidates = hits.filter((hit) =>
    [hit.firm_name, ...(hit.firm_other_names ?? [])].some((name) => expect.test(normalize(name))));
  return candidates.find((hit) => hit.firm_ia_scope === "ACTIVE") ?? candidates[0] ?? null;
}

const iapdSearchUrl = (query: string) =>
  "https://api.adviserinfo.sec.gov/search/firm?" + new URLSearchParams({
    query, hl: "false", nrows: "6", start: "0", r: "25", sort: "score desc", wt: "json",
  });

export async function lookupIapd(query: string): Promise<IapdHit[]> {
  const response = await fetch(iapdSearchUrl(query), {
    headers: { accept: "application/json", "user-agent": "Startfund research" },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) { await response.body?.cancel(); throw new Error(`SEC IAPD HTTP ${response.status}`); }
  return parseIapdSearch(await response.json());
}

const registrationOf = (hit: IapdHit | null): Funder["registration"] =>
  hit ? {
    authority: "SEC IAPD", crd: hit.firm_source_id,
    secFileNumber: hit.firm_ia_full_sec_number ?? hit.firm_ia_sec_number ?? null,
    scope: hit.firm_ia_scope ?? "Unknown",
    disclosureFlag: hit.firm_ia_disclosure_fl === "Y",
    branches: typeof hit.firm_branches_count === "number" ? hit.firm_branches_count : null,
    office: hit.office,
    url: `https://adviserinfo.sec.gov/firm/summary/${hit.firm_source_id}`,
  } : null;

const regionOf = (country: string | undefined): Opportunity["region"] =>
  country === "US" ? "US" : country === "DE" ? "DE" : country === "GB" ? "UK"
    : country && Object.hasOwn(euCountryCodes, country) ? "EU" : "Global";

const signalRights = "SEC IAPD is a public regulator database; registration facts describe the adviser entity, not an endorsement. Curated focus and markets come from the firm's official pages.";

const buildFunder = (seed: Seed, hit: IapdHit | null, linkLive: boolean | null, at: string): Funder => {
  const registration = registrationOf(hit);
  const hq = seed.hq;
  const scope = registration?.scope;
  const status: FunderStatus = scope === "ACTIVE" ? "Active" : scope === "INACTIVE" || scope === "CEASED" ? "Inactive"
    : linkLive === false ? "Unknown" : "Active";
  return {
    id: seed.id, name: seed.name, kind: seed.kind, url: seed.url, status,
    hq, markets: seed.markets, focusTopics: seed.focusTopics, stages: seed.stages,
    ...(seed.terms ? { terms: seed.terms } : {}),
    registration, linkLive, evidence: seed.evidence, checkedAt: at, fetchedAt: at,
  };
};

const verifyTtlMs = 72 * 3600 * 1000;
const paceMs = 250;

// Conservative liveness: only a clear 404/410 marks a link dead. Bot-protection or
// rate-limit responses (401/403/429) and network errors are unknown, never proof of closure.
async function checkLink(url: string): Promise<boolean | null> {
  const dead = (status: number) => status === 404 || status === 410 ? false : status < 400 ? true : null;
  try {
    const response = await fetch(url, {
      method: "HEAD", redirect: "follow",
      headers: { "user-agent": "Startfund research" },
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    if (response.status === 405 || response.status === 501 || response.status === 403 || response.status === 429) {
      try {
        const get = await fetch(url, { redirect: "follow", headers: { "user-agent": "Startfund research" }, signal: AbortSignal.timeout(8000) });
        await get.body?.cancel();
        return dead(get.status);
      } catch { return null; }
    }
    return dead(response.status);
  } catch { return null; }
}

type StoredRow = { id: string; kind: string; name: string; status: string; hq_country: string | null; markets: string; updated: string; data: string };

export async function listFunders(filter: { region?: string; topic?: string; kind?: string; status?: string } = {}): Promise<Funder[]> {
  const rows = (await (await db()).all("SELECT data FROM funders ORDER BY name")) as StoredRow[];
  const funders = rows.map((row) => JSON.parse(row.data) as Funder);
  const region = filter.region?.trim().toUpperCase();
  const topic = filter.topic?.trim().toLowerCase();
  return funders.filter((f) =>
    (!filter.kind || f.kind === filter.kind) &&
    (!filter.status || f.status === filter.status) &&
    (!region || (region.length === 2 && (f.hq?.country === region || f.markets.includes(region)))) &&
    (!topic || [...f.focusTopics, f.name].some((text) => text.toLowerCase().includes(topic))));
}

// Worker: refresh verification for each seed (72h per-firm cache), upsert funders rows,
// and journal changes (newly tracked funders, registration status/disclosure flips) as signals.
// The first-ever import is quiet: it establishes the baseline without flooding the journal.
export async function syncFunders(now: () => number = Date.now, options: { paceMs?: number } = {}): Promise<{ checked: number; changed: number; warnings: string[] }> {
  const pace = options.paceMs ?? paceMs;
  const store = await db();
  const existing = new Map(((await store.all("SELECT id,data FROM funders")) as StoredRow[])
    .map((row) => [row.id, JSON.parse(row.data) as Funder]));
  const quiet = existing.size === 0;
  let checked = 0, changed = 0;
  const warnings: string[] = [];
  for (const seed of funderSeeds) {
    const prior = existing.get(seed.id);
    if (prior && now() - Date.parse(prior.checkedAt) < verifyTtlMs) continue;
    const at = new Date(now()).toISOString();
    let hit: IapdHit | null = null;
    if (seed.iapd) {
      try {
        hit = matchIapdHit(await lookupIapd(seed.iapd.query), seed.iapd.expect);
        if (pace) await new Promise((resolve) => setTimeout(resolve, pace));
      } catch {
        warnings.push(`SEC IAPD lookup unavailable for ${seed.name}`);
        if (prior) continue;
      }
    }
    const linkLive = await checkLink(seed.url);
    const funder = buildFunder(seed, hit, linkLive, at);
    const writes: Statement[] = [{
      sql: "INSERT INTO funders VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind,name=excluded.name,status=excluded.status,hq_country=excluded.hq_country,markets=excluded.markets,updated=excluded.updated,data=excluded.data",
      args: [funder.id, funder.kind, funder.name, funder.status, funder.hq?.country ?? null, JSON.stringify(funder.markets), at, JSON.stringify(funder)],
    }];
    const changedFacts: { kind: string; title: string }[] = [];
    if (!prior && !quiet) {
      changedFacts.push({ kind: "Funder newly tracked", title: `${funder.name} added to the tracked funder directory` });
    } else if (prior && prior.registration?.scope !== funder.registration?.scope && funder.registration) {
      changedFacts.push({ kind: "Funder status changed", title: `${funder.name} registration status: ${prior.registration?.scope ?? "unregistered"} → ${funder.registration.scope}` });
    }
    if (prior && funder.registration && prior.registration && prior.registration.disclosureFlag !== funder.registration.disclosureFlag) {
      changedFacts.push({ kind: "Funder status changed", title: `${funder.name} SEC disclosure flag changed` });
    }
    for (const change of changedFacts) {
      const id = `funder-${funder.id}-${change.kind === "Funder newly tracked" ? "new" : at}`;
      const countries = [...new Set([...(funder.hq ? [funder.hq.country] : []), ...funder.markets])];
      writes.push({
        sql: "INSERT INTO signals VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET observed=excluded.observed,data=excluded.data",
        args: [id, "Funder directory", at, JSON.stringify({
          id, title: change.title, kind: change.kind, source: "Funder directory",
          url: funder.registration?.url ?? funder.url, observed: at, fetchedAt: at, rights: signalRights,
          region: regionOf(funder.hq?.country), countries,
          topicText: [funder.name, funder.kind, ...funder.focusTopics].join(" ").slice(0, 1500),
          searchText: " " + [...new Set((change.title + " " + funder.name).toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].join(" ") + " ",
        })],
      });
    }
    await store.batch(writes);
    checked++;
    if (changedFacts.length) changed++;
  }
  return { checked, changed, warnings };
}
