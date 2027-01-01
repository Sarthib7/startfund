import { z } from "zod";
import { db, type Statement } from "./database";
import { euCountryCodes, type Opportunity } from "./domain";
import { noteSource, safeReason } from "./run-details";

// Tracked funder directory: venture capital firms, accelerators and grant programs,
// normalized with headquarters region, markets served, focus topics, stages, published
// amounts (what a startup can receive and, where officially published, total awarded),
// intake cadence and verified status. Registration facts come only from official regulator
// lookups (SEC IAPD); they are operational facts about the adviser entity, not an
// endorsement or a reputation score. Amounts are quoted from official program pages
// (linked under evidence), never estimated.

export type FunderStage = Exclude<import("./domain").Profile["stage"], "Not sure">;
export type FunderStatus = "Active" | "Inactive" | "Unknown";
export type FunderKind = "VC" | "Accelerator" | "Grant";
export type Funder = {
  id: string;
  name: string;
  kind: FunderKind;
  url: string;
  status: FunderStatus;
  hq: { country: string; city?: string } | null;
  markets: string[];
  focusTopics: string[];
  stages: FunderStage[];
  terms?: string;
  awarded?: string;
  intake?: string;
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
  kind: FunderKind;
  url: string;
  hq: { country: string; city: string };
  markets: string[];
  focusTopics: string[];
  stages: FunderStage[];
  // terms: what a startup receives (ticket size / funding caps) as officially published.
  terms?: string;
  // awarded: total given out / program budget, only where an official figure is published.
  awarded?: string;
  // intake: application cadence (rolling, cohorts, call deadlines) as officially published.
  intake?: string;
  // closed: evidence-linked closure/replacement note; the only non-regulator path to Inactive.
  closed?: string;
  iapd?: { query: string; expect: RegExp };
  evidence: { title: string; url: string }[];
};

const eu27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];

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
  // — Germany & Europe (extended) —
  { id: "hv-capital", name: "HV Capital", kind: "VC", url: "https://www.hvcapital.com/",
    hq: { country: "DE", city: "Munich" }, markets: ["DE", "AT", "CH", "NL"],
    focusTopics: ["software", "consumer", "fintech", "climate", "deep tech"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "hv capital", expect: /^hv capital adviser gmbh/ },
    evidence: [ev("Official site", "https://www.hvcapital.com/")] },
  { id: "point-nine", name: "Point Nine Capital", kind: "VC", url: "https://www.pointnine.com/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "GB", "ES", "NL", "PL"],
    focusTopics: ["B2B SaaS", "marketplaces", "AI", "developer tools"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.pointnine.com/")] },
  { id: "cavalry", name: "Cavalry Ventures", kind: "VC", url: "https://www.cavalry.vc/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "AT", "NL", "GB"],
    focusTopics: ["software", "AI", "fintech", "consumer", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.cavalry.vc/")] },
  { id: "btov", name: "b2venture", kind: "VC", url: "https://www.b2venture.vc/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE", "CH", "AT"],
    focusTopics: ["software", "deep tech", "climate", "health", "consumer"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Official site", "https://www.b2venture.vc/")] },
  { id: "picus-capital", name: "Picus Capital", kind: "VC", url: "https://www.picuscap.com/",
    hq: { country: "DE", city: "Munich" }, markets: ["DE", "GB", "US", "IN"],
    focusTopics: ["fintech", "insurance tech", "HR tech", "climate", "health"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.picuscap.com/")] },
  { id: "creandum", name: "Creandum", kind: "VC", url: "https://www.creandum.com/",
    hq: { country: "SE", city: "Stockholm" }, markets: ["SE", "DE", "GB", "US"],
    focusTopics: ["software", "consumer", "fintech", "climate", "AI"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    iapd: { query: "creandum", expect: /^creandum/ },
    evidence: [ev("Official site", "https://www.creandum.com/")] },
  { id: "eqt-ventures", name: "EQT Ventures", kind: "VC", url: "https://eqtventures.com/",
    hq: { country: "SE", city: "Stockholm" }, markets: ["SE", "DE", "GB", "FR", "US"],
    focusTopics: ["software", "AI", "climate", "health", "deep tech"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://eqtventures.com/")] },
  { id: "heartcore", name: "Heartcore Capital", kind: "VC", url: "https://heartcore.vc/",
    hq: { country: "DK", city: "Copenhagen" }, markets: ["DK", "SE", "DE", "FR", "GB"],
    focusTopics: ["consumer", "software", "health", "climate", "AI"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://heartcore.vc/")] },
  { id: "byfounders", name: "byFounders", kind: "VC", url: "https://www.byfounders.vc/",
    hq: { country: "DK", city: "Copenhagen" }, markets: ["DK", "SE", "NO", "FI", "EE"],
    focusTopics: ["software", "climate", "fintech", "health"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.byfounders.vc/")] },
  { id: "hoxton", name: "Hoxton Ventures", kind: "VC", url: "https://www.hoxtonventures.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "DE", "FR", "SE"],
    focusTopics: ["software", "AI", "consumer", "marketplaces"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.hoxtonventures.com/")] },
  { id: "notion-capital", name: "Notion Capital", kind: "VC", url: "https://www.notion.vc/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "DE", "FR", "NL", "US"],
    focusTopics: ["B2B SaaS", "cloud", "fintech", "AI"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "notion capital", expect: /^notion capital$/ },
    evidence: [ev("Official site", "https://www.notion.vc/")] },
  { id: "octopus-ventures", name: "Octopus Ventures", kind: "VC", url: "https://octopusventures.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "US", "DE"],
    focusTopics: ["health", "fintech", "climate", "deep tech", "consumer"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Official site", "https://octopusventures.com/")] },
  { id: "seedcamp", name: "Seedcamp", kind: "VC", url: "https://seedcamp.com/",
    hq: { country: "GB", city: "London" }, markets: ["GB", "DE", "FR", "NL", "ES", "SE"],
    focusTopics: ["software", "fintech", "AI", "health", "consumer"],
    stages: stages("Pre-seed", "Seed"),
    iapd: { query: "seedcamp", expect: /^seedcamp/ },
    evidence: [ev("Official site", "https://seedcamp.com/")] },
  { id: "partech", name: "Partech", kind: "VC", url: "https://partechpartners.com/",
    hq: { country: "FR", city: "Paris" }, markets: ["FR", "DE", "GB", "US", "SN"],
    focusTopics: ["software", "fintech", "climate", "health", "consumer"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "partech partners", expect: /^partech partners$/ },
    evidence: [ev("Official site", "https://partechpartners.com/")] },
  { id: "kima", name: "Kima Ventures", kind: "VC", url: "https://kimaventures.com/",
    hq: { country: "FR", city: "Paris" }, markets: ["FR", "GB", "DE", "US"],
    focusTopics: ["software", "AI", "consumer", "fintech"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://kimaventures.com/")] },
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
    closed: "GGV Capital split in March 2024 into Granite Asia (Asia) and Notable Capital (US); the GGV brand no longer invests.",
    iapd: { query: "ggv capital llc", expect: /^ggv capital llc$/ },
    evidence: [ev("Official site", "https://www.ggvc.com/")] },
  // — China, Hong Kong & Asia (extended) —
  { id: "zhenfund", name: "ZhenFund", kind: "VC", url: "https://www.zhenfund.com/",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN"],
    focusTopics: ["technology", "consumer", "enterprise", "education", "AI"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.zhenfund.com/")] },
  { id: "legend-capital", name: "Legend Capital", kind: "VC", url: "https://www.legendcapital.com.cn/",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN"],
    focusTopics: ["technology", "healthcare", "consumer", "enterprise"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "legend capital", expect: /^legend capital$/ },
    evidence: [ev("Official site", "https://www.legendcapital.com.cn/")] },
  { id: "shunwei", name: "Shunwei Capital", kind: "VC", url: "https://www.shunwei.com/",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN", "HK"],
    focusTopics: ["consumer internet", "deep tech", "enterprise", "smart hardware"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://www.shunwei.com/")] },
  { id: "source-code", name: "Source Code Capital", kind: "VC", url: "https://www.sourcecodecap.com/en/",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN"],
    focusTopics: ["AI", "enterprise software", "consumer", "robotics"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://www.sourcecodecap.com/en/")] },
  { id: "linear-capital", name: "Linear Capital", kind: "VC", url: "https://www.linear.vc/",
    hq: { country: "CN", city: "Shanghai" }, markets: ["CN"],
    focusTopics: ["AI", "data infrastructure", "robotics", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    evidence: [ev("Official site", "https://www.linear.vc/")] },
  { id: "granite-asia", name: "Granite Asia (GGV Asia successor)", kind: "VC", url: "https://graniteasia.com/",
    hq: { country: "SG", city: "Singapore" }, markets: ["SG", "CN", "IN", "ID"],
    focusTopics: ["technology", "consumer", "fintech", "healthcare"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "granite asia capital", expect: /^granite asia capital/ },
    evidence: [ev("Official site", "https://graniteasia.com/")] },
  { id: "notable-capital", name: "Notable Capital (GGV US successor)", kind: "VC", url: "https://www.notablecap.com/",
    hq: { country: "US", city: "Menlo Park" }, markets: ["US", "IL"],
    focusTopics: ["software", "fintech", "e-commerce", "AI"],
    stages: stages("Seed", "Growth"),
    iapd: { query: "notable capital", expect: /^notable capital/ },
    evidence: [ev("Official site", "https://www.notablecap.com/")] },
  { id: "gobi-partners", name: "Gobi Partners", kind: "VC", url: "https://gobivc.com/",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK", "CN", "MY", "SG", "ID", "PH"],
    focusTopics: ["technology", "fintech", "consumer", "logistics", "climate"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://gobivc.com/")] },
  { id: "mindworks-capital", name: "MindWorks Capital", kind: "VC", url: "https://www.mindworks.vc/",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK", "CN", "SG", "ID"],
    focusTopics: ["technology", "logistics", "consumer", "enterprise"],
    stages: stages("Seed", "Growth"),
    evidence: [ev("Official site", "https://www.mindworks.vc/")] },
  { id: "beyond-ventures", name: "Beyond Ventures", kind: "VC", url: "https://www.beyondventures.hk/",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["technology", "deep tech", "smart city", "fintech"],
    stages: stages("Pre-seed", "Seed", "Growth"),
    evidence: [ev("Official site", "https://www.beyondventures.hk/")] },
  // — Accelerators and global multi-region programs —
  { id: "yc", name: "Y Combinator", kind: "Accelerator", url: "https://www.ycombinator.com/",
    hq: { country: "US", city: "San Francisco" }, markets: ["US", "GB", "DE", "IN", "FR", "CA"],
    focusTopics: ["software", "AI", "B2B", "consumer", "fintech", "healthcare", "hard tech"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Official standard deal published on the apply page; verify current terms at source.",
    intake: "Two batches per year (winter and summer), rolling applications.",
    iapd: { query: "y combinator", expect: /^y combinator/ },
    evidence: [ev("Apply / terms", "https://www.ycombinator.com/apply"), ev("Companies directory", "https://www.ycombinator.com/companies")] },
  { id: "techstars", name: "Techstars", kind: "Accelerator", url: "https://www.techstars.com/",
    hq: { country: "US", city: "New York" }, markets: ["US", "GB", "DE", "FR", "IL", "SG"],
    focusTopics: ["software", "fintech", "health", "climate", "space", "deep tech"],
    stages: stages("Pre-seed", "Seed"),
    terms: "Standard investment terms are published per program; verify the current offer at source.",
    intake: "Cohort programs with published application deadlines per city and vertical.",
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
  { id: "miracleplus", name: "MiraclePlus (YC China successor)", kind: "Accelerator", url: "https://www.miracleplus.com/",
    hq: { country: "CN", city: "Beijing" }, markets: ["CN"],
    focusTopics: ["technology", "AI", "consumer", "enterprise"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Standard accelerator investment published per cohort on the program site.",
    intake: "Cohort camps announced on the program site.",
    iapd: { query: "miracleplus", expect: /^miracleplus/ },
    evidence: [ev("Official site", "https://www.miracleplus.com/")] },
  { id: "startup-wise-guys", name: "Startup Wise Guys", kind: "Accelerator", url: "https://startupwiseguys.com/",
    hq: { country: "EE", city: "Tallinn" }, markets: ["EE", "LV", "LT", "PL", "DE", "IT"],
    focusTopics: ["B2B SaaS", "fintech", "AI", "cybersecurity", "sustainability"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    intake: "Vertical accelerator batches with published application windows.",
    evidence: [ev("Programs", "https://startupwiseguys.com/accelerators/")] },
  { id: "masschallenge", name: "MassChallenge", kind: "Accelerator", url: "https://masschallenge.org/",
    hq: { country: "US", city: "Boston" }, markets: ["US", "CH", "IL", "MX", "IE"],
    focusTopics: ["software", "health", "climate", "fintech", "deep tech"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Non-dilutive accelerator; cash prizes awarded per program (published per cohort).",
    intake: "Annual programs with published application windows.",
    evidence: [ev("Programs", "https://masschallenge.org/programs/")] },
  // — Grant programs (amounts only where officially published; verify at source) —
  { id: "nsf-sbir", name: "NSF SBIR/STTR (America's Seed Fund)", kind: "Grant", url: "https://seedfund.nsf.gov/",
    hq: { country: "US", city: "Alexandria" }, markets: ["US"],
    focusTopics: ["deep tech", "science", "hardware", "AI", "climate", "health"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Non-dilutive: Phase I up to $305,000, Phase II up to $1,000,000 per published program guidelines.",
    intake: "Rolling submissions with published windows.",
    evidence: [ev("Program site", "https://seedfund.nsf.gov/"), ev("Apply", "https://seedfund.nsf.gov/apply/")] },
  { id: "nih-sbir", name: "NIH SBIR/STTR", kind: "Grant", url: "https://sbir.nih.gov/",
    hq: { country: "US", city: "Bethesda" }, markets: ["US"],
    focusTopics: ["health", "biotech", "medical devices", "digital health"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Statutory award caps published annually in the omnibus solicitation.",
    intake: "Three standard receipt dates per year.",
    evidence: [ev("Program site", "https://sbir.nih.gov/"), ev("Funding opportunities", "https://sbir.nih.gov/funding")] },
  { id: "doe-sbir", name: "DOE SBIR/STTR", kind: "Grant", url: "https://science.osti.gov/sbir",
    hq: { country: "US", city: "Washington" }, markets: ["US"],
    focusTopics: ["clean energy", "energy efficiency", "nuclear", "advanced manufacturing"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Phase I/II award caps published in each funding opportunity announcement.",
    intake: "Annual calls with published deadlines.",
    evidence: [ev("Program site", "https://science.osti.gov/sbir")] },
  { id: "eic-accelerator", name: "EIC Accelerator", kind: "Grant", url: "https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en",
    hq: { country: "BE", city: "Brussels" }, markets: [...eu27, "NO", "IS", "GB", "TR", "IL"],
    focusTopics: ["deep tech", "breakthrough innovation", "climate", "health", "AI"],
    stages: stages("Seed", "Growth"),
    terms: "Grant component up to €2.5M; optional EIC Fund equity investment per the EIC Work Programme.",
    awarded: "Part of the €10.1B European Innovation Council budget for 2021–2027 (European Commission).",
    intake: "Published cut-off dates, several per year.",
    evidence: [ev("Program page", "https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en")] },
  { id: "horizon-europe", name: "Horizon Europe", kind: "Grant", url: "https://research-and-innovation.ec.europa.eu/funding/funding-opportunities/funding-programmes-and-open-calls/horizon-europe_en",
    hq: { country: "BE", city: "Brussels" }, markets: [...eu27, "NO", "IS", "GB", "TR", "IL"],
    focusTopics: ["research", "innovation", "climate", "health", "digital", "energy"],
    stages: stages("Idea", "Pre-seed", "Seed", "Growth"),
    terms: "Consortium R&D grants; funding rates published per call.",
    awarded: "€95.5B total programme budget 2021–2027 (European Commission).",
    intake: "Calls with deadlines in the Work Programme.",
    evidence: [ev("Programme page", "https://research-and-innovation.ec.europa.eu/funding/funding-opportunities/funding-programmes-and-open-calls/horizon-europe_en")] },
  { id: "eurostars", name: "Eurostars (Eureka)", kind: "Grant", url: "https://www.eurekanetwork.org/programmes/eurostars/",
    hq: { country: "BE", city: "Brussels" }, markets: [...eu27, "GB", "CH", "NO", "TR"],
    focusTopics: ["SME R&D", "international collaboration", "deep tech", "health", "manufacturing"],
    stages: stages("Seed", "Growth"),
    terms: "Public co-funding of project costs via national agencies (rates published per country).",
    intake: "Two cut-off dates per year.",
    evidence: [ev("Programme page", "https://www.eurekanetwork.org/programmes/eurostars/")] },
  { id: "exist-gruenderstipendium", name: "EXIST Gründerstipendium", kind: "Grant", url: "https://www.exist.de/EN/Home/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE"],
    focusTopics: ["university spin-offs", "technology", "software", "any sector"],
    stages: stages("Idea", "Pre-seed"),
    terms: "Stipend up to €3,000/month for 12 months plus up to €30,000 for materials and coaching (published).",
    intake: "Rolling applications via universities.",
    evidence: [ev("EXIST program portal", "https://www.exist.de/EN/Home/")] },
  { id: "exist-forschungstransfer", name: "EXIST Forschungstransfer", kind: "Grant", url: "https://www.exist.de/EN/Home/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE"],
    focusTopics: ["research-based spin-offs", "deep tech", "science"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Two-phase funding for research transfer (published caps on the program page).",
    intake: "Rolling applications via research institutions.",
    evidence: [ev("EXIST program portal", "https://www.exist.de/EN/Home/")] },
  { id: "invest-zuschuss", name: "INVEST – Zuschuss für Wagniskapital", kind: "Grant", url: "https://www.bafa.de/DE/Unternehmen/Finanzierung/INVEST/invest_node.html",
    hq: { country: "DE", city: "Eschborn" }, markets: ["DE"],
    focusTopics: ["innovative startups", "any sector"],
    stages: stages("Pre-seed", "Seed"),
    terms: "25% tax-free grant on qualifying angel investments (published by BAFA).",
    intake: "Rolling applications.",
    evidence: [ev("BAFA program page", "https://www.bafa.de/DE/Unternehmen/Finanzierung/INVEST/invest_node.html")] },
  { id: "zim", name: "ZIM (Zentrales Innovationsprogramm Mittelstand)", kind: "Grant", url: "https://www.zim.de/",
    hq: { country: "DE", city: "Berlin" }, markets: ["DE"],
    focusTopics: ["SME R&D", "cooperation projects", "manufacturing", "technology"],
    stages: stages("Seed", "Growth"),
    terms: "R&D cooperation grants for SMEs; funding rates published per call.",
    intake: "Rolling applications.",
    evidence: [ev("Program site", "https://www.zim.de/")] },
  { id: "innovate-uk-smart", name: "Innovate UK Smart Grants", kind: "Grant", url: "https://www.ukri.org/councils/innovate-uk/",
    hq: { country: "GB", city: "Swindon" }, markets: ["GB"],
    focusTopics: ["innovation", "any sector"],
    stages: stages("Seed", "Growth"),
    terms: "Historic rounds funded up to £2M per project.",
    closed: "Paused since April 2023 — no new rounds; replaced by competition-specific Innovate UK grants listed on Find a Grant.",
    evidence: [ev("Innovate UK", "https://www.ukri.org/councils/innovate-uk/")] },
  { id: "innovate-uk-competitions", name: "Innovate UK innovation competitions", kind: "Grant", url: "https://apply-for-innovation-funding.service.gov.uk/competition/search",
    hq: { country: "GB", city: "Swindon" }, markets: ["GB"],
    focusTopics: ["innovation", "net zero", "health", "AI", "manufacturing"],
    stages: stages("Seed", "Growth"),
    terms: "Grant amounts and funding rates published per competition.",
    intake: "Continuous competitions with published deadlines.",
    evidence: [ev("Competition search", "https://apply-for-innovation-funding.service.gov.uk/competition/search")] },
  { id: "cyberport-ccmf", name: "Cyberport Creative Micro Fund", kind: "Grant", url: "https://www.cyberport.hk/en/cyberport-creative-micro-fund",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["digital tech", "creative tech", "software", "AI"],
    stages: stages("Idea", "Pre-seed"),
    terms: "HK$100,000 seed grant (published).",
    intake: "Cohort intake with published deadlines.",
    evidence: [ev("Program page", "https://www.cyberport.hk/en/cyberport-creative-micro-fund")] },
  { id: "cyberport-incubation", name: "Cyberport Incubation Programme", kind: "Grant", url: "https://www.cyberport.hk/en/incubation",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["digital tech", "fintech", "AI", "web3", "smart living"],
    stages: stages("Idea", "Pre-seed", "Seed"),
    terms: "Up to HK$500,000 financial assistance plus workspace and support (published).",
    intake: "Cohort intake with published deadlines.",
    evidence: [ev("Program page", "https://www.cyberport.hk/en/incubation")] },
  { id: "hkstp-ideation", name: "HKSTP Ideation", kind: "Grant", url: "https://www.hkstp.org/en/programmes/ideation",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["deep tech", "biotech", "AI", "robotics", "greentech"],
    stages: stages("Idea", "Pre-seed"),
    terms: "HK$100,000 seed support (published).",
    intake: "Cohort intake with published deadlines.",
    evidence: [ev("Program page", "https://www.hkstp.org/en/programmes/ideation")] },
  { id: "hkstp-incubation", name: "HKSTP Incubation Programmes", kind: "Grant", url: "https://www.hkstp.org/en/programmes/incubation",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["deep tech", "biotech", "AI", "robotics", "greentech"],
    stages: stages("Pre-seed", "Seed"),
    terms: "Financial aid packages published per program track.",
    intake: "Cohort intake with published deadlines.",
    evidence: [ev("Incubation programmes", "https://www.hkstp.org/en/programmes/incubation")] },
  { id: "tvp-hk", name: "Technology Voucher Programme (ITF)", kind: "Grant", url: "https://tvp.itf.gov.hk/en-US",
    hq: { country: "HK", city: "Hong Kong" }, markets: ["HK"],
    focusTopics: ["SME digitalization", "technology adoption"],
    stages: stages("Growth"),
    terms: "75% funding of technology adoption projects, cumulative ceiling HK$600,000 (published).",
    closed: "Ceased accepting applications after 31 December 2024 (official notice on the program site).",
    evidence: [ev("Program site", "https://tvp.itf.gov.hk/en-US")] },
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

// A lapsed or missing registration never proves a firm stopped operating (many active
// non-US investors hold no current SEC registration), so it marks Unknown, never Inactive.
// Inactive requires documented closure (curated, evidence-linked) or proven unreachability.
const buildFunder = (seed: Seed, hit: IapdHit | null, linkLive: boolean | null, at: string): Funder => {
  const registration = registrationOf(hit);
  const hq = seed.hq;
  const scope = registration?.scope;
  const status: FunderStatus = seed.closed ? "Inactive"
    : scope === "ACTIVE" ? "Active"
    : scope ? "Unknown"
    : linkLive === false ? "Unknown" : "Active";
  return {
    id: seed.id, name: seed.name, kind: seed.kind, url: seed.url, status,
    hq, markets: seed.markets, focusTopics: seed.focusTopics, stages: seed.stages,
    ...(seed.terms ? { terms: seed.terms } : {}),
    ...(seed.awarded ? { awarded: seed.awarded } : {}),
    ...(seed.intake ? { intake: seed.intake } : {}),
    registration, linkLive,
    evidence: seed.closed ? [...seed.evidence, { title: `Closure note: ${seed.closed}`, url: seed.url }] : seed.evidence,
    checkedAt: at, fetchedAt: at,
  };
};

const verifyTtlMs = 72 * 3600 * 1000;
const paceMs = 250;

// Conservative liveness: only a clear 404/410 marks a link dead. Bot-protection or
// rate-limit responses (401/403/429), server errors and network errors are unknown, never proof of closure.
export const deadStatus = (status: number): boolean | null => status === 404 || status === 410 ? false : status < 400 ? true : null;
// A deep link that redirects to the site's home page is not proof the page itself still exists.
export function redirectedHome(requested: string, response: { redirected: boolean; url: string }): boolean {
  if (!response.redirected) return false;
  try {
    const from = new URL(requested), to = new URL(response.url);
    const path = (u: URL) => u.pathname.replace(/\/+$/, "") || "/";
    return to.origin === from.origin && path(from) !== "/" && path(to) === "/";
  } catch { return false; }
}
export type LinkProbe = { live: boolean | null; status: number | null; redirectedHome: boolean; text: string };
const linkHeaders = { "user-agent": "Startfund research" };
// Shared fetcher behind every link check in the app: lib/funders.ts's own 72h funder-directory
// sync (HEAD only, body:false) and lib/link-checks.ts's catalog/offer runner, which asks for the
// page text (body:true) when it also has to look for a quoted amount.
export async function probeLink(url: string, options: { body?: boolean } = {}): Promise<LinkProbe> {
  const empty: LinkProbe = { live: null, status: null, redirectedHome: false, text: "" };
  try {
    if (!options.body) {
      const response = await fetch(url, { method: "HEAD", redirect: "follow", headers: linkHeaders, signal: AbortSignal.timeout(8000) });
      await response.body?.cancel();
      // Some sites answer HEAD with an error, even 404, for a page that opens fine. Only a GET settles that.
      if (response.status < 400)
        return { live: deadStatus(response.status), status: response.status, redirectedHome: redirectedHome(url, response), text: "" };
    }
    const response = await fetch(url, { redirect: "follow", headers: linkHeaders, signal: AbortSignal.timeout(8000) });
    const text = response.status < 400 ? (await response.text().catch(() => "")).slice(0, 300_000) : (await response.body?.cancel(), "");
    return { live: deadStatus(response.status), status: response.status, redirectedHome: redirectedHome(url, response), text };
  } catch { return empty; }
}
async function checkLink(url: string): Promise<boolean | null> {
  const probe = await probeLink(url);
  return probe.redirectedHome ? null : probe.live;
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

// The directory as it is in the code, before a check has run. We can't say yet whether a funder is active.
export const seedFunders = (): Funder[] =>
  funderSeeds.map(seed => ({...buildFunder(seed, null, null, ""), status: seed.closed ? "Inactive" : "Unknown"}));

export async function projectFunders() {
  const stored = new Map((await listFunders()).map(funder => [funder.id, funder]));
  for (const funder of seedFunders()) if (!stored.has(funder.id)) stored.set(funder.id, funder);
  return [...stored.values()];
}

// Worker: refresh verification for each seed (72h per-firm cache), upsert funders rows,
// and journal changes (newly tracked funders, registration status/disclosure flips) as signals.
// The first-ever import is quiet: it establishes the baseline without flooding the journal.
// About 70 s when every funder is due. The rest waits for the next run, oldest check first, so a slow day can't use up the pipeline's time.
const syncBudgetMs = 90_000;
// After this many failed lookups in a row the registry is down, and asking 40 more times would only cost 8 s each.
const maxRefusals = 3;
export async function syncFunders(now: () => number = Date.now, options: { paceMs?: number; budgetMs?: number; force?: boolean } = {}): Promise<{ checked: number; changed: number; warnings: string[] }> {
  const pace = options.paceMs ?? paceMs;
  const store = await db();
  const existing = new Map(((await store.all("SELECT id,data FROM funders")) as StoredRow[])
    .map((row) => [row.id, JSON.parse(row.data) as Funder]));
  const quiet = existing.size === 0;
  let checked = 0, changed = 0, refusals = 0;
  const warnings: string[] = [], started = Date.now(), budget = options.budgetMs ?? syncBudgetMs;
  const checkedAt = (id: string) => existing.get(id)?.checkedAt ?? "";
  const due = funderSeeds.filter(({ id }) => options.force || !(now() - Date.parse(checkedAt(id)) < verifyTtlMs))
    .sort((a, b) => checkedAt(a.id).localeCompare(checkedAt(b.id)));
  for (const [index, seed] of due.entries()) {
    // The first import has to finish: a funder added on a later day would be announced as new.
    if (!quiet && Date.now() - started >= budget) {
      noteSource({ reason: `out of time, ${due.length - index} funders left for the next run` });
      break;
    }
    const prior = existing.get(seed.id);
    const at = new Date(now()).toISOString();
    let hit: IapdHit | null = null;
    if (seed.iapd) {
      try {
        if (refusals >= maxRefusals) throw new Error("SEC IAPD is not answering");
        hit = matchIapdHit(await lookupIapd(seed.iapd.query), seed.iapd.expect);
        if (pace) await new Promise((resolve) => setTimeout(resolve, pace));
        refusals = 0;
      } catch (error) {
        if (++refusals <= maxRefusals) noteSource({ reason: `SEC IAPD: ${safeReason(error)}` });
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
  noteSource({ found: checked, changed });
  return { checked, changed, warnings };
}
