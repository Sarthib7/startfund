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

const lanes=["Grants","Tenders","Investors","Open-source funding","Startup credits"];
const skillCurlCommand=`curl -s ${guideUrl}`;
const featuredBrands=["sequoia","a16z","accel","yc","techstars","nlnet","sovereign-tech","nsf","vercel","github","aws","cognition"] as const;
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
const steps=[
 {n:"01",title:"Scan",body:"Search public programs and funding signals. Follow the official link to check the terms."},
 {n:"02",title:"Rank",body:"Confirm your company profile. See which deadlines, regions, and requirements fit your project."},
 {n:"03",title:"Monitor",body:"Follow funding changes through the API or MCP. Premium members can opt into weekly digests."},
];
const sourceNotes=[
 {title:"Open source has its own lane",body:"Direct open-source grants sit beside programs that require a startup."},
 {title:"Credits stay separate",body:"Cloud and software credits are not cash. The catalog labels them separately."},
 {title:"Open means open",body:"Closed programs do not count toward the apply-now total."},
 {title:"A source for every listing",body:"Official program links stay separate from live calls, so you can check what is open before you apply."},
];
const samplePrograms=[
 {id:"nsf-seed",title:"America's Seed Fund (NSF SBIR/STTR)",summary:"Up to $2M · 0% equity"},
 {id:"nlnet-restack",summary:"€5,000 to €50,000"},
 {id:"devin-startups",summary:"$15k credits + matching"},
 {id:"aws-open-source-credits",summary:"Promotional cloud credits"},
] as const;
const catalog=curatedProgramRows(new Date().toISOString());
const sampleMonth=new Intl.DateTimeFormat("en-US",{month:"short",year:"numeric",timeZone:"UTC"});
const sampleRows=samplePrograms.flatMap<RadarPreviewRow>(sample=>{
 const item=catalog.find(program=>program.id===sample.id);
 if(!item)return [];
 return [{
  id:item.id,
  title:"title" in sample?sample.title:item.title,
  category:item.kind==="Grant"?"Grants":"Credits",
  region:item.region,
  summary:sample.summary,
  status:item.deadline?`${item.status} · ${sampleMonth.format(new Date(item.deadline))}`:item.status??"",
  url:item.url,
  source:new URL(item.url).hostname,
 }];
});

function McpTools(){
 return <div className="mcp-public-tools">
  {toolGroups.map(group=><section key={group.title} className="tool-group">
   <h3>{group.title}</h3>
   <ul>{group.tools.map(tool=><li key={tool.name}><code>{tool.name}</code><p>{tool.does}</p></li>)}</ul>
  </section>)}
 </div>;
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
     <p className="landing-eyebrow">SOURCE-BACKED FUNDING RADAR · MCP LIVE</p>
     <h1>Find the funding your startup is missing.</h1>
     <p className="landing-sub">Find grants, tenders, accelerators, investors, and credits that fit your company. Check the source for each match.</p>
     <div className="landing-install">
      <AgentAudience
       skill={<div className="agent-command">
        <div className="term">
         <div className="term-head"><span className="term-title">Give your agent the skill</span></div>
         <div className="term-body">
          <pre><code>{skillCurlCommand}</code></pre>
          <SkillCopy actions={[{label:"Copy command",value:skillCurlCommand,confirmation:"Command copied."}]}/>
          <pre><code>{guideUrl}</code></pre>
          <SkillCopy actions={[{label:"Copy skill URL",value:guideUrl,confirmation:"Skill URL copied."}]}/>
         </div>
        </div>
        <p className="agent-note">Paste the skill URL into any agent, or curl it directly. <a href="/SKILL.md">Open SKILL.md</a>.</p>
       </div>}
       config={<div className="agent-command">
        <div className="term">
         <div className="term-head"><span className="term-title">Manual MCP config</span></div>
         <div className="term-body">
          <pre><code>{remoteInstallConfig}</code></pre>
          <SkillCopy actions={[{label:"Copy config",value:remoteInstallConfig,confirmation:"Config copied."}]}/>
         </div>
        </div>
        <p className="agent-note">For clients that take a JSON block. Endpoint <code className="inline-code">{mcpEndpoint}</code>.</p>
       </div>}
      />
      <ol className="agent-connect" aria-label="Connect your agent">
       <li>Copy the MCP config (or skill URL) into your agent.</li>
       <li>Your agent opens an authorization link.</li>
       <li>Create your account and approve.</li>
       <li>Free access: live opportunities, monitoring, funder fit.</li>
      </ol>
      <p className="agent-note">Funder matches cite source evidence (focus, stage, market, registration); portfolio history is not claimed.</p>
     </div>
     <div className="landing-cta"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/catalog">Explore catalog</Link></div>
    </div>
    <div className="radar-stage">
     <LandingRadarPreview rows={sampleRows}/>
    </div>
   </section>
   <ul className="lane-strip" aria-label="Funding lanes">{lanes.map(lane=><li key={lane}>{lane}</li>)}</ul>
   <section className="landing-band tools-section" id="tools">
    <div className="landing-section">
     <div className="section-head"><h2>Twelve public tools, one endpoint.</h2><p>Use MCP to find funding, prepare outreach, or follow changes from your own agent.</p></div>
     <McpTools/>
    </div>
   </section>
   <section className="landing-section landing-work" id="product">
    <div className="section-head"><h2>Search less. Apply with better evidence.</h2></div>
    <ol className="step-list">{steps.map(step=><li key={step.n}><span className="step-n">{step.n}</span><div><h3>{step.title}</h3><p>{step.body}</p></div></li>)}</ol>
   </section>
   <section className="landing-section funding-coverage" aria-labelledby="coverage-title">
    <div className="section-head"><h2 id="coverage-title">Who and what we track.</h2><Link className="coverage-link" href="/catalog">Explore the catalog</Link></div>
    <ul className="funding-brand-grid">{featuredBrands.map(key=>{const brand=fundingBrands[key];return <li key={key}><a href={brand.url} target="_blank" rel="noreferrer"><FundingLogo url={brand.url}/><span><strong>{brand.name}</strong><small>{brand.group}</small></span></a></li>;})}</ul>
    <p className="coverage-note">A selection of tracked organizations and program providers. Independent directory, not a partnership or endorsement.</p>
   </section>
   <section className="landing-band landing-split">
    <div className="landing-section">
     <div className="section-head"><h2>Know what you can apply for.</h2><p>Startfund keeps open-source funding, startup credits, and official application links distinct.</p></div>
     <ul className="source-notes">{sourceNotes.map(note=><li key={note.title}><h3>{note.title}</h3><p>{note.body}</p></li>)}</ul>
    </div>
   </section>
   <section className="landing-section waitlist-section" id="waitlist">
    <div><h2>Create your account.</h2><p>Sign in with your email and your account is created on first sign-in. No invite needed.</p></div>
    <div className="landing-cta" id="access"><Link className="landing-button dark" href="/login?next=%2Fapp">Create account</Link><Link className="landing-button light" href="/login?next=%2Fapp">Sign in</Link></div>
   </section>
  </main>
  <footer className="landing-footer"><span>Startfund</span><span>Source-backed funding intelligence for builders.</span></footer>
 </div>;
}
