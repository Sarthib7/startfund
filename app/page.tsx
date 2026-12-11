import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";
import { fundingBrands } from "./funding-brands";
import { SkillCopy } from "./skill-copy";
import { AgentAudience } from "./agent-audience";
import { guideUrl, mcpEndpoint } from "./.well-known/_lib/discovery";
import { remoteInstallConfig } from "./.well-known/_lib/skill";

const productCards=[
 {title:"Source-backed discovery",body:"Scan grants, tenders, investors, corporate programs, and open-source funding paths. Every match keeps a link back to its source."},
 {title:"Fit-ranked shortlists",body:"Enter the company profile once. Startfund ranks deadlines, regions, prerequisites, and funding type before you spend time applying."},
 {title:"Agent-ready monitoring",body:"Track opportunity changes through the API and MCP feed. Premium weekly digests keep the shortlist current without another manual search."},
];
const lanes=["Grants","Tenders","Investors","Open-source funding","Startup credits"];
// Readable in the page, copied as the compact form handlers expect.
const skillCurlCommand=`curl -s ${guideUrl}`;
const featuredBrands=["sequoia","a16z","accel","yc","techstars","nlnet","sovereign-tech","nsf","vercel","github","aws","cognition"] as const;
// Public MCP tools from the skill guide (operator tools stay off the landing page).
const publicTools=[
 "search_funding",
 "analyze_company",
 "recommend",
 "builder_bundle",
 "funding_report",
 "get_funding_updates",
 "get_account_state",
 "draft_outreach",
 "share_report",
 "suggest_opportunity",
 "update_delivery_preferences",
] as const;

function McpTools(){
 return <ul className="mcp-public-tools" aria-label="Public MCP tools">{publicTools.map(tool=><li key={tool}><code>{tool}</code></li>)}</ul>;
}

export default function Landing(){
 return <div className="landing-shell">
  <header className="landing-nav">
   <Link href="/" className="brand"><BrandMark/> Startfund</Link>
   <nav aria-label="Primary"><a href="#product">Product</a><Link href="/catalog">Explore funding</Link><Link href="/pricing">Pricing</Link></nav>
   <div className="landing-nav-actions"><Link className="landing-login" href="/login?next=%2Fapp">Sign in</Link><Link className="landing-button dark small" href="/login?next=%2Fapp">Create account</Link></div>
  </header>
  <main>
   <section className="landing-hero">
    <div className="landing-copy"><p className="eyebrow"><span className="live"/> STARTFUND</p><h1>Find the funding your startup is missing.</h1></div>
    <div className="landing-aside"><p>Startfund scans public funding sources and ranks what fits your company. Connect the MCP in Claude or Cursor, or sign in to use the app.</p><div className="landing-cta"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/login?next=%2Fapp">Sign in</Link></div></div>
    <section className="agent-access" aria-labelledby="agent-access-title">
     <AgentAudience
      human={<div className="agent-command">
       <p className="agent-lead">Install Startfund in Claude or Cursor with this MCP config. Copy it, add the server, then call the public tools.</p>
       <div className="agent-field">
        <code>{remoteInstallConfig}</code>
        <SkillCopy actions={[{label:"Copy config",value:remoteInstallConfig,confirmation:"Config copied."}]}/>
       </div>
       <p className="agent-endpoint"><span>Endpoint</span> <code>{mcpEndpoint}</code></p>
       <McpTools/>
       <div className="agent-access-actions">
        <a className="landing-button light" href="/SKILL.md">Read the guide</a>
       </div>
      </div>}
      agent={<div className="agent-command">
       <div className="agent-field">
        <code>{skillCurlCommand}</code>
        <SkillCopy actions={[{label:"Copy command",value:skillCurlCommand,confirmation:"Copied to clipboard."}]}/>
       </div>
       <p className="agent-endpoint"><span>Endpoint</span> <code>{mcpEndpoint}</code></p>
       <div className="agent-field">
        <code>{remoteInstallConfig}</code>
        <SkillCopy actions={[{label:"Copy config",value:remoteInstallConfig,confirmation:"Config copied."}]}/>
       </div>
       <McpTools/>
      </div>}
     />
    </section>
    <ul className="lane-strip" aria-label="Funding lanes">{lanes.map(lane=><li key={lane}>{lane}</li>)}</ul>
    <section className="funding-coverage" aria-labelledby="coverage-title">
     <div className="coverage-heading"><div><p className="eyebrow">A WIDER FUNDING LANDSCAPE</p><h2 id="coverage-title">From your first credits to your next round.</h2></div><Link href="/catalog">Explore the catalog <span aria-hidden="true">↗</span></Link></div>
     <ul className="funding-brand-grid">{featuredBrands.map(key=>{const brand=fundingBrands[key];return <li key={key}><a href={brand.url} target="_blank" rel="noreferrer"><FundingLogo url={brand.url}/><span><strong>{brand.name}</strong><small>{brand.group}</small></span><span className="brand-link-arrow" aria-hidden="true">↗</span></a></li>;})}</ul>
     <p className="coverage-note">A selection of tracked organizations and program providers. Independent directory, not a partnership or endorsement.</p>
    </section>
   </section>
   <section className="landing-section landing-work" id="product">
    <h2>Search less. Apply with better evidence.</h2>
    <dl className="work-list">{productCards.map(card=><div key={card.title}><dt>{card.title}</dt><dd>{card.body}</dd></div>)}</dl>
   </section>
   <section className="landing-split">
    <div><h2>Open-source funding for maintainers and venture-backed teams.</h2></div>
    <div className="source-notes"><p>Direct open-source grants sit beside startup-dependent credits.</p><p>Credits are labeled as credits, not cash.</p><p>Closed programs do not inflate the count.</p><p>The catalog separates official program links from live opportunities, so builders can tell what is actually open.</p></div>
   </section>
   <section className="waitlist-section" id="waitlist">
    <div><h2>Create your account.</h2><p>Sign in with your email and your account is created on first sign-in. No invite needed.</p></div>
    <div className="waitlist-card" id="access"><div className="landing-cta"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/login?next=%2Fapp">Sign in</Link></div></div>
   </section>
  </main>
  <footer className="landing-footer"><span>Startfund</span><span>Source-backed funding intelligence for builders.</span></footer>
 </div>;
}
