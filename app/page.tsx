import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";
import { fundingBrands } from "./funding-brands";
import { SkillCopy } from "./skill-copy";
import { AgentAudience } from "./agent-audience";
import { LandingRadarPreview, type RadarPreviewRow } from "./landing-radar-preview";
import { guideUrl, mcpEndpoint } from "./.well-known/_lib/discovery";
import { remoteInstallConfig } from "./.well-known/_lib/skill";
import { curatedProgramRows } from "../lib/programs";

export const metadata = {
 title: "Startfund | Funding radar for your AI agent",
 description: "Connect your agent to Startfund via MCP. Find grants, investors and startup credits with eligibility rules, deadlines and official links.",
};

const agentPrompt = `Read ${guideUrl} and connect to ${mcpEndpoint} if Startfund MCP isn’t set up yet. Ask me before changing any settings. Review my project and confirm my company profile with me. Then find funding that fits. Include eligibility rules, amounts, deadlines and official links. List credits separately from cash grants.`;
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
  {name:"get_funding_updates",does:"Page through the Pro updates journal."},
  {name:"update_delivery_preferences",does:"Set Premium digest and alert preferences."},
 ]},
] as const;

const steps = [
 ["Connect Startfund", "Paste the setup prompt into your agent or add the server URL in its MCP settings. Sign in by email and approve access."],
 ["Describe your project", "Share your website or explain what you’re building. Confirm your location, stage and company details before your agent ranks matches."],
 ["Check the shortlist", "Compare deadlines and eligibility rules against the official sources. Pick a match and ask your agent to draft an introduction."],
];

const catalog = curatedProgramRows(new Date().toISOString());
const samples = [
 ["nlnet-restack", "€5,000 to €50,000", "Open internet projects must release their work under a free and open-source license."],
 ["nsf-seed", "Up to $2M across phases", "US small businesses start with a Project Pitch. Full proposals need an invitation."],
 ["aws-open-source-credits", "Cloud credits", "For active, community-led projects. Venture-backed projects do not qualify."],
 ["github-startups", "$10,000 in credits", "Requires outside funding, a participating partner and a company at Series B or earlier."],
];
const rows = samples.flatMap<RadarPreviewRow>(([id, amount, note]) => {
 const item = catalog.find(program => program.id === id);
 if (!item) return [];
 return [{ id, title: item.title, url: item.url, amount, note,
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
  <header className="landing-nav">
   <Link href="/" className="brand"><BrandMark size={32}/>Startfund</Link>
   <nav aria-label="Primary">
    <a href="#product">How it works</a><Link href="/catalog">Catalog</Link><Link href="/pricing">Pricing</Link><a href="#tools">Developers</a>
   </nav>
   <Link className="landing-login" href="/login?next=%2Fapp">Sign in <span aria-hidden="true">↗</span></Link>
  </header>
  <main>
   <section className="landing-hero">
    <SurveyMap/>
    <div className="landing-intro">
     <p className="landing-label">
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 12 19 5"/><path d="M12 12V2a10 10 0 0 1 7 3Z" fill="currentColor" opacity=".3"/></svg>
      Startfund MCP
     </p>
     <h1>Give your agent<br/>a <em>funding radar.</em></h1>
     <p className="landing-sub">Find grants, investors and startup credits that fit your project. Get deadlines, amounts and official links right in your chat.</p>
     <AgentAudience endpoint={mcpEndpoint} config={remoteInstallConfig} prompt={agentPrompt}/>
    </div>
   </section>
   <FounderJourney/>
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
     <span className="landing-label">0{i+1}</span><h3>{title}</h3><p>{body}</p>
    </li>)}</ol>
   </section>
   <section className="landing-section" id="tools">
    <h2>Developer reference</h2>
    <details><summary>Remote MCP configuration</summary>
     <p>Add this HTTP server to your MCP client. Sign in with Startfund when prompted.</p>
     <pre><code>{remoteInstallConfig}</code></pre><SkillCopy label="Copy config" value={remoteInstallConfig}/>
    </details>
    <details><summary>Agent skill</summary>
     <p><a href="/SKILL.md">Open SKILL.md</a> for setup instructions, tool selection and troubleshooting.</p>
     <pre><code>curl -s {guideUrl}</code></pre>
     <div className="skill-actions"><SkillCopy label="Copy skill URL" value={guideUrl}/><SkillCopy label="Copy command" value={`curl -s ${guideUrl}`}/></div>
    </details>
    <details><summary>12 public tools</summary><McpTools/></details>
   </section>
  </main>
  <footer className="landing-footer">
   <a className="brand" href="#"><BrandMark/>Startfund</a>
   <Link href="/catalog">Explore catalog</Link><Link href="/pricing">Pricing</Link><Link href="/login?next=%2Fapp">Create account</Link>
  </footer>
 </div>;
}

// The trail is decorative. All controls and results work without motion or JS.
function FounderJourney() {
 return <div className="founder-journey" aria-hidden="true">
  <div className="journey-world">
   <img src="/brand/founder-journey.svg" width="800" height="128" alt=""/>
   <div className="journey-traveler">
    <svg viewBox="0 0 32 32" shapeRendering="crispEdges" fill="#252e38">
     <ellipse cx="15" cy="30" rx="10" ry="1.5" opacity=".2"/>
     <g className="journey-skis">
      <path d="M0 29h28v-2h3v3h-2v1H0zM2 26h23v1H2z"/>
      <path fill="#bc4b26" d="M0 28h28v1H0z"/>
      <path d="M21 19 3 28h3l16-8z"/>
     </g>
     <g className="journey-stride">
      <path d="M11 21h5v5h-3v3H7v-3h3zM16 21h5v5h3v3h-6v-3h-2z"/>
     </g>
     <g className="journey-body">
      <path d="M11 15h10v5h2v3H10v-6h1z"/>
      <path fill="#196455" d="M13 16h7v4h-4v2h-4z"/>
      <path fill="#53ad88" d="M16 16h3v3h3v2h-5z"/>
      <path d="M6 13h7v2h1v8H5v-8h1z"/>
      <path fill="#ed692d" d="M7 14h5v8H6v-6h1z"/><path fill="#ffbc50" d="M7 15h5v2H7zM6 19h4v2H6z"/>
      <path d="M12 5h9v2h2v4h2v2h-3v3H12v-2h-2V7h2z"/>
      <path fill="#ffca88" d="M16 9h6v3h2v1h-3v2h-5v-2h-2v-2h2z"/>
      <path d="M19 10h2v2h-2z"/>
      <path fill="#ba3926" d="M10 8h14v2H10zM12 4h10v4H12zM9 15h12v2H9zM5 13h5v2H5zM2 14h4v2H2z"/>
      <path fill="#ff8734" d="M12 6h9v2h-9zM14 4h6v2h-6zM10 8h11v1H10zM14 15h7v1h-7z"/>
     </g>
    </svg>
   </div>
   <svg className="journey-letter" viewBox="0 0 24 22" shapeRendering="crispEdges">
    <path fill="#54382d" d="M2 2h20v14h-8l-2 3-2-3H2z"/>
    <path fill="#fff8ce" d="M3 3h18v12H3z"/><path d="m3 4 9 6 9-6" fill="none" stroke="#b25530" strokeWidth="1.5"/>
    <path fill="#db562b" d="M10 8h4v4h-4z"/>
   </svg>
  </div>
 </div>;
}
