import type { Metadata } from "next";
import { FounderJourney } from "./founder-journey";
import { ThemeToggle } from "./theme";
import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";
import { fundingBrands } from "./funding-brands";
import { SkillCopy } from "./skill-copy";
import { AgentAudience } from "./agent-audience";
import { LandingRadarPreview, type RadarPreviewRow } from "./landing-radar-preview";
import { guideUrl, mcpEndpoint, origin } from "./.well-known/_lib/discovery";
import { remoteInstallConfig } from "./.well-known/_lib/skill";
import { curatedProgramRows } from "../lib/programs";
import { planCards } from "../lib/plan-cards";
import { LandingShortlist, landingExample } from "./landing-shortlist";
import { PlanCards } from "./pricing/plan-cards";
import { LegalLinks } from "./legal-links";
import "./legal.css";

const preview = {
 title: "Startfund — Give your agent a funding radar.",
 description: "Find grants, investors and startup credits through your AI agent. Get eligibility rules, deadlines and official sources with Startfund MCP.",
 images: [{
  url: `${origin}/brand/startfund-social.png`, width: 1200, height: 630, type: "image/png",
  alt: "Startfund: Give your agent a funding radar. A pixel-art team works in an office with a rooftop garden.",
 }],
};

export const metadata = {
 title: "Startfund | Funding radar for your AI agent",
 description: "Connect your agent to Startfund via MCP. Find grants, investors and startup credits with eligibility rules, deadlines and official links.",
 alternates: { canonical: `${origin}/` },
 openGraph: { ...preview, type: "website", siteName: "Startfund", url: `${origin}/` },
 twitter: { ...preview, card: "summary_large_image" },
} satisfies Metadata;

const agentPrompt = `Read ${guideUrl} and follow it. If Startfund isn’t set up yet, help me choose the right setup. Ask me before changing any settings. Then review my project and confirm my company profile with me. Find funding that fits. Include eligibility rules, amounts, deadlines and official links. List credits separately from cash grants.`;
const featuredBrands = ["nlnet", "nsf", "yc", "sequoia", "aws", "github"] as const;
const toolGroups=[
 {title:"Discover & rank",tools:[
  {name:"search_funding",does:"Find listings and funding signals."},
  {name:"analyze_company",does:"Draft a profile from a company URL."},
  {name:"recommend",does:"Rank matches for a confirmed profile."},
  {name:"builder_bundle",does:"Find free tiers and startup credits."},
 ]},
 {title:"Reports & outreach",tools:[
  {name:"funding_report",does:"Get a report with amounts and sources."},
  {name:"draft_outreach",does:"Draft a message for one ranked match."},
  {name:"share_report",does:"Publish a read-only report snapshot."},
  {name:"suggest_opportunity",does:"Submit an official listing for review."},
  {name:"submit_feedback",does:"Send consented feedback, disputes, or bug tickets."},
 ]},
 {title:"Account & live feed",tools:[
  {name:"get_account_state",does:"Read your plan, analysis balance, and limits."},
  {name:"get_funding_updates",does:"See what changed since your last check."},
  {name:"update_delivery_preferences",does:"Set Premium digest and alert preferences."},
 ]},
] as const;

const steps = [
 ["Connect Startfund", "Copy the prompt and paste it into your AI agent. The agent reads our guide, helps you choose a setup and asks before it changes anything."],
 ["Describe your project", "Share your website or explain what you’re building. Confirm your location, stage and company details before your agent ranks matches."],
 ["Check the shortlist", "Compare deadlines and eligibility rules against the official sources. Pick a match and ask your agent to draft an introduction."],
];

const setups = [
 {name:"MCP",does:<>Use Startfund inside your chat assistant. Sign in by email, no key needed.</>},
 {name:"API key",does:<>Let your own code use Startfund. Create a key in <Link href="/app/profile">your profile</Link> with a paid plan.</>},
 {name:"REST API",does:<>Search, match and get reports from a script or server. See the <a href="/openapi-v1.yaml">API reference</a>.</>},
 {name:"Weekly routine",does:<>Your agent looks for new funding every week. It never applies for you.</>},
];

const now = new Date().toISOString();
const catalog = curatedProgramRows(now);
const example = landingExample(catalog, now);
const samples = [
 ["nlnet-restack", "€5,000 to €50,000", "Open internet projects must release their work under a free and open-source license."],
 ["nsf-seed", "Up to $2M across phases", "US small businesses start with a Project Pitch. Full proposals need an invitation."],
 ["aws-open-source-credits", "Cloud credits", "For active, community-led projects. Venture-backed projects do not qualify."],
 ["github-startups", "$10,000 in credits", "Requires outside funding, a participating partner and a company at Series B or earlier."],
];
const rows = samples.flatMap<RadarPreviewRow>(([id, amount, note]) => {
 const item = catalog.find(program => program.id === id);
 if (!item) return [];
 return [{ id, title: item.title, url: item.url, amount, note, logo: <FundingLogo url={item.url} size={32}/>,
  category: item.kind === "Grant" ? "Grants" : "Credits", deadline: item.deadline }];
});

function McpTools(){
 return <div className="mcp-public-tools">
  {toolGroups.map(group=><section key={group.title} className="tool-group">
   <h3>{group.title}</h3>
   <ul>{group.tools.map(tool=><li key={tool.name}><code>{tool.name}</code><p>{tool.does}</p></li>)}</ul>
  </section>)}
 </div>;
}

// Contours are decorative. Each group interpolates between two hand-drawn ridges.
function SurveyMap() {
 const ridges = [
  [[-10,97, 90,97, 116,219, 224,218, 316,383, 419,404, 421,576, 648,652],
   [-10,499, 47,508, 67,566, 70,593, 85,618, 102,631, 111,650, 127,652]],
  [[825,652, 1024,553, 884,405, 1053,374, 1061,166, 1216,185, 1322,37, 1450,42],
   [1340,652, 1378,622, 1350,586, 1400,581, 1417,524, 1443,520, 1451,518, 1455,511]],
 ];
 return <svg className="survey-map" aria-hidden="true" viewBox="0 0 1440 640" preserveAspectRatio="none" fill="none">
  {ridges.map(([outer, inner]) => <g key={outer[0]} stroke="currentColor">
   {Array.from({length:36}, (_,i) => {
    const points = outer.map((n,j) => Math.round(n + (inner[j] - n) * i / 35));
    const d = `M${points.slice(0,2)} C${points.slice(2,8)} S${points.slice(8)}`;
    return <path key={i} d={d} opacity={i%5 === 0 ? .55 : .29} strokeWidth={i%5 === 0 ? 1.2 : .85}/>;
   })}
  </g>)}
  <path d="M-5 560 130 445 288 491 380 341 295 182 360 -5 M1110 652 1064 529 1234 387 1320 460 1450 324 M1234 387 1190 232 1346 108 1450 157" stroke="currentColor" strokeDasharray="4 6" opacity=".75"/>
  {[[130,445],[288,491],[380,341],[295,182],[1064,529],[1234,387],[1320,460],[1190,232],[1346,108]].map(([x,y],i) =>
   <g key={x} transform={`translate(${x} ${y})`} className="survey-point">
    {i%3 === 0 && <><circle r="21" stroke="currentColor" opacity=".3"/><circle r="13" fill="currentColor" opacity=".13"/></>}
    <circle r={i%3 === 0 ? 6 : 4} fill="currentColor" stroke="var(--paper)" strokeWidth="2"/>
   </g>)}
 </svg>;
}

export default function Landing() {
 return <div className="landing-shell">
  <div className="landing-map" aria-hidden="true"><SurveyMap/></div>
  <header className="landing-nav">
   <Link href="/" className="brand"><BrandMark size={32}/>Startfund</Link>
   <nav aria-label="Primary">
    <a href="#product">How it works</a><Link href="/catalog">Catalog</Link><a href="#pricing">Pricing</a><a href="#tools">Developers</a>
   </nav>
   <div className="landing-actions">
    <ThemeToggle/>
    <Link className="landing-login" href="/login?next=%2Fapp">Sign in <span aria-hidden="true">↗</span></Link>
   </div>
  </header>
  <main>
  <div className="landing-layout">
   <section className="landing-hero">
    <div className="landing-intro">
     <p className="landing-label">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 12 19 5"/><path d="M12 12V2a10 10 0 0 1 7 3Z" fill="currentColor" opacity=".3"/></svg>
      Agent skill and MCP
     </p>
     <h1>Give your agent<br/>a <em>funding radar.</em></h1>
     <p className="landing-sub">Find grants, investors and startup credits that fit your project. Get deadlines, amounts and official links right in your chat.</p>
     <AgentAudience guide={guideUrl} endpoint={mcpEndpoint} config={remoteInstallConfig} prompt={agentPrompt}/>
     <p className="landing-web">Not using an AI agent? <Link href="/login?next=%2Fapp">Find funding in your browser</Link></p>
    </div>
   </section>
   <div className="office-backdrop"><FounderJourney/></div>
   <LandingRadarPreview rows={rows}/>
   <section className="landing-coverage" aria-label="Funding coverage">
    <p className="landing-label">In the Startfund catalog</p>
    <ul>{featuredBrands.map(key => {
     const brand = fundingBrands[key];
     return <li key={key}><a href={brand.url} target="_blank" rel="noreferrer"><FundingLogo url={brand.url} size={34}/>{brand.name}</a></li>;
    })}</ul>
    <p>Grants, tenders, accelerators, investors and credits. Listings do not imply an endorsement.</p>
   </section>
   <section className="landing-section" id="product">
    <h2>How it works</h2>
    <ol className="landing-steps">{steps.map(([title, body],i) => <li key={title}>
     <span className="landing-step" aria-hidden="true">{i+1}</span><h3>{title}</h3><p>{body}</p>
    </li>)}</ol>
   </section>
   <section className="landing-section" id="tools">
    <h2>Developer reference</h2>
    <p>The <a href="/SKILL.md">setup guide</a> is one file that your agent can read. It helps you set up:</p>
    <ul className="setup-list">{setups.map(({name, does}) => <li key={name}><h3>{name}</h3><p>{does}</p></li>)}</ul>
    <details><summary>Agent skill</summary>
     <p>Give your agent this URL, or run the command to read the guide first.</p>
     <pre><code>curl -fsS {guideUrl}</code></pre>
     <div className="skill-actions"><SkillCopy label="Copy skill URL" value={guideUrl}/><SkillCopy label="Copy command" value={`curl -fsS ${guideUrl}`}/></div>
    </details>
    <details><summary>Remote MCP configuration</summary>
     <p>Add this HTTP server to your MCP client. Sign in with Startfund when prompted.</p>
     <pre><code>{remoteInstallConfig}</code></pre><SkillCopy label="Copy config" value={remoteInstallConfig}/>
    </details>
    <details><summary>12 public tools</summary><McpTools/></details>
   </section>
  </div>
  {example.matches.length > 1 && <section className="landing-wide landing-browser" id="browser">
   <div>
    <h2>No agent? Use your browser.</h2>
    <p>Describe your idea once. You see how much you could apply for, and a ranked list that says why each program fits, what isn’t clear yet and when it closes.</p>
    <Link className="landing-button install-button" href="/login?next=%2Fapp">Find my funding</Link>
    <p className="landing-small">Free. You only need an email address.</p>
   </div>
   <LandingShortlist {...example} now={now}/>
  </section>}
  <section className="landing-wide" id="pricing">
   <h2>Start free. Upgrade to see it all.</h2>
   <PlanCards cards={planCards()} action={plan => plan === "Free" ?
    <Link className="landing-button" href="/login?next=%2Fapp">Start free</Link> :
    <Link className="landing-button" href={`/login?next=${encodeURIComponent(`/pricing?plan=${plan}`)}`}>Choose {plan}</Link>}/>
   <p className="landing-small">Fit is worked out the same way on every plan. The same account works in your browser and your agent.</p>
  </section>
  </main>
  <footer className="landing-footer">
   <a className="brand" href="#"><BrandMark/>Startfund</a>
   <Link href="/catalog">Explore catalog</Link><a href="#pricing">Pricing</a><Link href="/login?next=%2Fapp">Create account</Link><LegalLinks/>
  </footer>
 </div>;
}
