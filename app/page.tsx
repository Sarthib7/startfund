import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";
import { fundingBrands } from "./funding-brands";
import { SkillCopy } from "./skill-copy";
import { AgentAudience } from "./agent-audience";
import { guideUrl, mcpEndpoint } from "./.well-known/_lib/discovery";
import { remoteInstallConfig } from "./.well-known/_lib/skill";

const lanes=["Grants","Tenders","Investors","Open-source funding","Startup credits"];
// Readable in the page, copied as the compact form handlers expect.
const skillCurlCommand=`curl -s ${guideUrl}`;
const featuredBrands=["sequoia","a16z","accel","yc","techstars","nlnet","sovereign-tech","nsf","vercel","github","aws","cognition"] as const;
// Public MCP tools from the skill guide (operator tools stay off the landing page).
const publicTools=[
 {name:"search_funding",does:"Search catalog entries and funding signals before a profile exists."},
 {name:"analyze_company",does:"Turn a company URL into a draft profile."},
 {name:"recommend",does:"Ranked shortlist with a funding check for a confirmed profile."},
 {name:"builder_bundle",does:"Free tiers, startup credits, and builder perks."},
 {name:"funding_report",does:"Cited report with amounts, ranges, totals, and sources."},
 {name:"get_funding_updates",does:"Pro update journal, paged by cursor."},
 {name:"get_account_state",does:"Plan, analysis balance, and limits for the signed-in account."},
 {name:"draft_outreach",does:"Outreach draft for a ranked listing id."},
 {name:"share_report",does:"Public read-only snapshot URL for a report."},
 {name:"suggest_opportunity",does:"Submit an official funding page for operator review."},
 {name:"update_delivery_preferences",does:"Digest and alert settings for a Premium account."},
] as const;
const steps=[
 {n:"01",title:"Scan",body:"Grants, tenders, investors, corporate programs, and open-source funding paths. Every match keeps a link back to its source."},
 {n:"02",title:"Rank",body:"Enter the company profile once. Startfund ranks deadlines, regions, prerequisites, and funding type before you spend time applying."},
 {n:"03",title:"Monitor",body:"Track opportunity changes through the API and MCP feed. Premium weekly digests keep the shortlist current without another manual search."},
];

function McpTools(){
 return <table className="tools-table">
  <tbody>{publicTools.map(tool=><tr key={tool.name}><td><code>{tool.name}</code></td><td>{tool.does}</td></tr>)}</tbody>
 </table>;
}

export default function Landing(){
 return <div className="landing-shell">
  <header className="landing-nav">
   <Link href="/" className="brand"><BrandMark/> Startfund</Link>
   <nav aria-label="Primary"><a href="#tools">Tools</a><a href="#product">Product</a><Link href="/catalog">Explore funding</Link><Link href="/pricing">Pricing</Link></nav>
   <div className="landing-nav-actions"><Link className="landing-login" href="/login?next=%2Fapp">Sign in</Link><Link className="landing-button dark small" href="/login?next=%2Fapp">Create account</Link></div>
  </header>
  <main>
   <section className="landing-hero">
    <div className="landing-copy">
     <h1>Find the funding your startup is missing.</h1>
     <p className="landing-sub">Startfund scans public funding sources and ranks what fits your company. Connect the MCP server to your agent in one paste, or sign in and work in the app.</p>
     <div className="landing-cta"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/login?next=%2Fapp">Sign in</Link></div>
     <p className="landing-endpoint"><span>Endpoint</span> <code>{mcpEndpoint}</code></p>
    </div>
    <div className="landing-install">
     <AgentAudience
      human={<div className="agent-command">
       <div className="term">
        <div className="term-head"><span className="term-title">Install in Claude or Cursor</span></div>
        <div className="term-body">
         <pre><code>{remoteInstallConfig}</code></pre>
         <SkillCopy actions={[{label:"Copy config",value:remoteInstallConfig,confirmation:"Config copied."}]}/>
        </div>
       </div>
       <p className="agent-note">Paste the config into your MCP client, then call the public tools. <a href="/SKILL.md">Read the guide</a>.</p>
      </div>}
      agent={<div className="agent-command">
       <div className="term">
        <div className="term-head"><span className="term-title">Read the skill, then connect</span></div>
        <div className="term-body">
         <pre><code>{skillCurlCommand}</code></pre>
         <SkillCopy actions={[{label:"Copy command",value:skillCurlCommand,confirmation:"Copied to clipboard."}]}/>
         <pre><code>{remoteInstallConfig}</code></pre>
         <SkillCopy actions={[{label:"Copy config",value:remoteInstallConfig,confirmation:"Config copied."}]}/>
        </div>
       </div>
       <p className="agent-note">Endpoint <code className="inline-code">{mcpEndpoint}</code></p>
      </div>}
     />
    </div>
   </section>
   <ul className="lane-strip" aria-label="Funding lanes">{lanes.map(lane=><li key={lane}>{lane}</li>)}</ul>
   <section className="landing-section tools-section" id="tools">
    <div className="section-head"><h2>Eleven public tools, one endpoint.</h2><p>Every tool runs over MCP and reads from tracked, source-linked funding data.</p></div>
    <div className="mcp-public-tools"><McpTools/></div>
   </section>
   <section className="landing-section landing-work" id="product">
    <div className="section-head"><h2>Search less. Apply with better evidence.</h2></div>
    <ol className="step-list">{steps.map(step=><li key={step.n}><span className="step-n">{step.n}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></li>)}</ol>
   </section>
   <section className="landing-section funding-coverage" aria-labelledby="coverage-title">
    <div className="section-head"><h2 id="coverage-title">From your first credits to your next round.</h2><Link className="coverage-link" href="/catalog">Explore the catalog <span aria-hidden="true">→</span></Link></div>
    <ul className="funding-brand-grid">{featuredBrands.map(key=>{const brand=fundingBrands[key];return <li key={key}><a href={brand.url} target="_blank" rel="noreferrer"><FundingLogo url={brand.url}/><span><strong>{brand.name}</strong><small>{brand.group}</small></span><span className="brand-link-arrow" aria-hidden="true">→</span></a></li>;})}</ul>
    <p className="coverage-note">A selection of tracked organizations and program providers. Independent directory, not a partnership or endorsement.</p>
   </section>
   <section className="landing-section landing-split">
    <div className="section-head"><h2>Open-source funding for maintainers and venture-backed teams.</h2></div>
    <div className="source-notes"><p>Direct open-source grants sit beside startup-dependent credits.</p><p>Credits are labeled as credits, not cash.</p><p>Closed programs do not inflate the count.</p><p>The catalog separates official program links from live opportunities, so builders can tell what is actually open.</p></div>
   </section>
   <section className="landing-section waitlist-section" id="waitlist">
    <div><h2>Create your account.</h2><p>Sign in with your email and your account is created on first sign-in. No invite needed.</p></div>
    <div className="landing-cta" id="access"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/login?next=%2Fapp">Sign in</Link></div>
   </section>
  </main>
  <footer className="landing-footer"><span>Startfund</span><span>Source-backed funding intelligence for builders.</span></footer>
 </div>;
}
