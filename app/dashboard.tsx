"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { FundingLogo } from "./funding-logo";
import { deadlineSummary, kinds, listingStatus, opportunityLocation, regions, selectProfileRegion, type Profile, type Radar, type Match, type Opportunity } from "../lib/domain";
import { digestHtml } from "../lib/digest";
import { ShareControls } from "./share-controls";
import { SuggestOpportunity } from "./suggest-opportunity";
import { MatchAnalytics } from "./match-analytics";
import { plans,type Plan } from "../lib/plans";
import { ReportSummary } from "./report-summary";
import { AgentAnalysis } from "./agent-analysis";
import {BriefsPanel} from "./briefs-panel";
import { ProjectCheckReport } from "./project-check-report";
import { TrackRecordCard } from "./track-record-card";
import { DeliveryPreferences } from "./delivery-preferences";
import type { DeliverySettings } from "../lib/premium-preferences";
import type { AnalysisBalance } from "../lib/analysis-allowance";

type Draft={why:string;subject:string;body:string;mode:string};
class UsageLimitError extends Error {}
function requestError(res:Response,data:{error?:string;pricing?:string},fallback:string){
 const message=data.error??fallback;
 return res.status===429 ? new UsageLimitError(message+(data.pricing?" See plans for higher limits.":"")) : new Error(message);
}
const names={Grant:"Grants",Tender:"Tenders",Accelerator:"Accelerators",VC:"Investors",Perks:"Free builder bundle",Growth:"Growth"} as const;
const formatDate=(value:string)=>new Intl.DateTimeFormat("en",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(value));
const money=(value:number,m:Match)=>new Intl.NumberFormat("en",{style:"currency",currency:m.currency,maximumFractionDigits:0}).format(value);
const initialClean=(p:Profile)=>selectProfileRegion({...p,name:"",description:"",sector:"",email:"",companyCountry:undefined,developerCountries:undefined,companySubdivision:undefined,developerSubdivisions:undefined,priorNihAward:undefined,plansClinicalTrial:undefined,traction:undefined,teamSize:undefined,raiseTarget:undefined});

export default function Dashboard({initialProfile,initialRadar,initialSample,initialNow,signedIn,initialBalance,plan}:{initialProfile:Profile;initialRadar:Radar;initialSample:boolean;initialNow:string;signedIn:boolean;initialBalance:AnalysisBalance|null;plan:Plan}){
 const [profile,setProfile]=useState(initialProfile),[saved,setSaved]=useState(initialProfile),[radar,setRadar]=useState(initialRadar);
 const [teamCountries,setTeamCountries]=useState(initialProfile.developerCountries?.join(", ")??"");
 const [teamSubdivisions,setTeamSubdivisions]=useState(initialProfile.developerSubdivisions?.join(", ")??"");
 const [raiseCurrency,setRaiseCurrency]=useState<NonNullable<Profile["raiseTarget"]>["currency"]>(initialProfile.raiseTarget?.currency??"USD");
 const [sample,setSample]=useState(initialSample),[edit,setEdit]=useState(false),[confirmation,setConfirmation]=useState(false);
 const [balance,setBalance]=useState(initialBalance);
 const [pending,setPending]=useState(false),[error,setError]=useState(""),[filter,setFilter]=useState<string>("All");
 const [bundle,setBundle]=useState<Opportunity[]|null>(null);
 const [prompt,setPrompt]=useState(""),[looking,setLooking]=useState(false),[turns,setTurns]=useState<{question:string;answer:string}[]>([]);
 const [selected,setSelected]=useState<Match|null>(null),[draft,setDraft]=useState<Draft|null>(null),[draftError,setDraftError]=useState(""),[copy,setCopy]=useState("");
 const [digest,setDigest]=useState(false),[digestEligible,setDigestEligible]=useState<boolean|null>(null);
 const [deliveryPreferences,setDeliveryPreferences]=useState<DeliverySettings>();
 const [digestPending,setDigestPending]=useState(false),[digestBusy,setDigestBusy]=useState(false),[digestError,setDigestError]=useState("");
 const digestRefresh=useRef(0);
 const resultsRef=useRef<HTMLElement>(null),digestRef=useRef<HTMLElement>(null),companyRef=useRef<HTMLInputElement>(null);
 const lastListing=useRef<Match|null>(null);
 const setupRef=useRef<HTMLElement>(null);
 const missingFields=[...(!profile.description.trim()?["description"]:[]),...(!profile.sector.trim()?["sector"]:[])];
 const automaticProfile=selectProfileRegion(profile);
 const scrollTo=(element:HTMLElement|null)=>{element?.scrollIntoView({block:"start",behavior:"smooth"});element?.focus({preventScroll:true});};
 function editField(name:string){
  setEdit(true);
  requestAnimationFrame(()=>scrollTo(setupRef.current?.querySelector<HTMLElement>(`[name="${name}"]`)??null));
 }
 const refreshDigest=useCallback(async ()=>{
  const refresh=++digestRefresh.current;
  try{
   const response=await fetch("/api/digest");
   if(!response.ok)return;
   const data=await response.json();
   if(refresh===digestRefresh.current){
    setDigestEligible(data.eligible===true);setDigestPending(data.pending===true);setDeliveryPreferences(data.preferences);
   }
  }catch{}
 },[]);
 useEffect(()=>{
  if(!digest)return;
  scrollTo(digestRef.current);
  void refreshDigest();
  window.addEventListener("focus",refreshDigest);
  return ()=>window.removeEventListener("focus",refreshDigest);
 },[digest,refreshDigest]);
 async function cancelDigest(){
  setDigestBusy(true);setDigestError("");
  try{
   const response=await fetch("/api/digest",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"unsubscribe"})});
   if(!response.ok&&response.status!==409)throw new Error();
   setDigestPending(false);
   if(response.status===409)setDigestError("This request is no longer pending.");
   await refreshDigest();
  }catch{setDigestError("Couldn’t cancel the request. Try again.");}
  finally{setDigestBusy(false);}
 }
 useEffect(()=>{
  if(!selected)return;
  const controller=new AbortController();
  fetch("/api/draft",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:selected.id}),signal:controller.signal})
   .then(async r=>{const data=await r.json();if(!r.ok)throw requestError(r,data,"Draft unavailable.");if(!controller.signal.aborted)setDraft(data);})
   .catch(e=>{if(!controller.signal.aborted)setDraftError(e.message||"Draft unavailable.");});
  return ()=>controller.abort();
 },[selected]);
 async function scan(event?:FormEvent){
  event?.preventDefault();setPending(true);setError("");
  try{
   const input={...(profile.regionExplicit?profile:automaticProfile),developerCountries:teamCountries.split(/[\s,]+/).filter(Boolean),developerSubdivisions:teamSubdivisions.split(/[\s,]+/).filter(Boolean)};
   const res=await fetch("/api/radar",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(input)});
   const data=await res.json();if(!res.ok)throw requestError(res,data,"Scan unavailable.");
   setSaved(input);setRadar(data);setFilter("All");setBundle(null);setSelected(null);setSample(false);setConfirmation(false);setEdit(false);
   requestAnimationFrame(()=>scrollTo(resultsRef.current));
  }catch(e){setError(e instanceof Error?e.message:"Scan unavailable.");}
  finally{setPending(false);}
 }
 async function ask(event:FormEvent){
  event.preventDefault();const question=prompt.trim();if(!question)return;
  setPrompt("");setLooking(true);let answer="";
  try{
   if(/\b(?:due|deadline|closing|soon)\b/i.test(question)){
    const next=radar.matches.filter(m=>m.deadline&&listingStatus(m)==="Open").sort((a,b)=>a.deadline!.localeCompare(b.deadline!)).slice(0,3);
    answer=next.length?next.map(m=>`${m.title} — ${formatDate(m.deadline!)}`).join("\n"):"No open matches have a listed deadline.";
   }else if(/\bwhy\b/i.test(question)){
    const listing=radar.matches.find(m=>question.toLowerCase().includes(m.title.toLowerCase()))??lastListing.current??radar.matches[0];
    answer=listing?`${listing.title}: ${listing.reason}.`:"Run a scan first to see why a listing matched.";
   }else if(/\b(?:perks|bundle|credits|free apis?)\b/i.test(question)&&
     (/^(?:what|where|which|how|can|could|do|are|is|show|find|list|tell|give)\b/i.test(question)||/\?$/.test(question)||
     (!sample&&/^(?:perks|credits|builder bundle|free builder bundle|free apis?)$/i.test(question)))){
    const {email:_email,...bundleProfile}=saved;
    const res=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"builder_bundle",profile:bundleProfile})});
    const data=await res.json();
    if(!res.ok)throw requestError(res,data,"Builder bundle unavailable.");
    setBundle(data);setFilter("Perks");
    requestAnimationFrame(()=>scrollTo(resultsRef.current));
    answer="I opened the Free builder bundle. Each item links to the provider’s current terms.";
   }else if(question.includes(".")&&!/\s/.test(question)){
    const res=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"analyze_company",company:question})});
    const reply=await res.json();
    if(res.status===429)throw requestError(res,reply,"Company lookup unavailable.");
    if(reply.profile){
     setProfile(reply.profile);setTeamCountries("");setTeamSubdivisions("");setConfirmation(true);setEdit(!reply.profile.sector||!reply.profile.description);
     answer="I found these details on the company website. Review them before scanning.";
    }else{setEdit(true);answer=reply.message??reply.error??"Couldn’t read the website. Enter the company details below.";}
   }else{
    setProfile({...initialClean(profile),name:question.slice(0,80)});setTeamCountries("");setTeamSubdivisions("");setEdit(true);setConfirmation(false);
    answer="Share the company’s website so I can read it, or enter a short description and sector below.";
   }
  }catch(e){answer=e instanceof UsageLimitError?e.message:"I couldn’t complete that request. Try again or enter your company details.";}
  finally{setTurns(previous=>[...previous.slice(-4),{question,answer}]);setLooking(false);}
 }
 async function copyDraft(){
  if(!draft)return;
  try{await navigator.clipboard.writeText(draft.subject+"\n\n"+draft.body);setCopy("Copied");}
  catch{setCopy("Couldn’t copy. Select the text to copy it.");}
 }
 const shown=radar.matches.filter(m=>filter==="All"||m.kind===filter);
 const shownBundle=filter==="Perks"?bundle:null;
 const resultCount=shownBundle?.length??shown.length;
 function choose(m:Match){lastListing.current=m;setDraft(null);setCopy("");setDraftError("");setSelected(m);}
 return <div className="shell">
  <header className="app-nav"><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline">FUNDING RADAR</span><Link className="app-nav-link active" href="/app">Overview</Link><Link className="app-nav-link" href="/catalog">Funding catalog</Link><Link className="app-nav-link" href="/pricing">Plans and billing</Link><button className="app-nav-link nav-button" onClick={()=>setDigest(!digest)} aria-expanded={digest}>{digest?"Close digest":"Weekly digest"}</button><form action="/api/auth/logout" method="post"><button className="app-nav-link nav-button">Sign out</button></form><div className="app-nav-note">Startfund workspace<br/><span>{plans.Free.scan} scans · {plans.Free.draft} drafts daily</span></div></header>
  <main>
   <div className="hero dashboard-hero"><div><p className="eyebrow"><span className="live"/> STARTUP INTELLIGENCE</p><h1>Funding command center<span>.</span></h1><p>Ranked evidence, deadlines, and outreach for {saved.name}.</p></div><div className="dashboard-metrics" aria-label="Scan summary"><article><span>Matches</span><strong>{radar.matches.length+(radar.lockedCount??0)}</strong></article><article><span>Top fit</span><strong>{radar.matches.length?Math.max(...radar.matches.map(m=>m.score))+"%":"—"}</strong></article><article><span>Closing soon in view</span><strong>{radar.matches.filter(m=>m.deadline&&listingStatus(m)==="Open"&&Date.parse(m.deadline)-Date.parse(initialNow)<1209600000).length}</strong></article><article><span>Plan</span><strong>{plan}</strong><Link href="/pricing">Compare ↗</Link></article></div></div>
   <section className="panel intake" aria-label="Funding assistant">
    <form onSubmit={ask}><label htmlFor="company">Company website or name</label><div className="ask"><input id="company" ref={companyRef} required maxLength={240} value={prompt} onChange={e=>setPrompt(e.target.value)} placeholder="e.g. yourcompany.com"/><button className="primary" disabled={looking}>{looking?"Working…":"Continue →"}</button></div><p className="meta">Review your company profile, then run a scan to build a scored funding report.</p></form>
    {turns.length>0&&<div className="turns" aria-live="polite">{turns.map((turn,i)=><p key={i}><strong>{turn.question}</strong><br/>{turn.answer}</p>)}</div>}
    <div className="intake-actions">{sample&&<span className="badge">Sample: {initialProfile.name}</span>}<button className="secondary" onClick={()=>setEdit(!edit)}>{edit?"Hide details":"Edit details"}</button><button className="secondary" onClick={()=>{setProfile(initialClean(initialProfile));setTeamCountries("");setTeamSubdivisions("");setConfirmation(false);setEdit(true);}}>Clear</button></div>
    {confirmation&&<div className="profile-confirm"><div className="intake-actions">{[profile.name,profile.sector,profile.companyCountry??regions[profile.region],profile.stage].filter(Boolean).map((value,i)=><button key={i} className="secondary" onClick={()=>setEdit(true)}>{value}</button>)}</div><p>{profile.description}</p>{missingFields.length?<button className="secondary" onClick={()=>editField(missingFields[0])}>Add {missingFields.map(field=>"a "+field).join(" and ")} to scan</button>:<button className="primary" disabled={pending} onClick={()=>scan()}>{pending?"Scanning…":"Confirm and scan →"}</button>}</div>}
    {error&&!edit&&<p className="error" role="alert">{error}</p>}
   </section>
   <div className={edit?"workspace":"workspace single"}>
    {edit&&<section className="panel setup" ref={setupRef}><div className="section-kicker">01 / SETUP</div><h2>Startup profile</h2>
     <form onSubmit={scan}>
     <label>Startup<input required maxLength={80} value={profile.name} onChange={e=>setProfile({...profile,name:e.target.value})}/></label>
     <label>What you do<textarea name="description" required rows={3} maxLength={400} value={profile.description} onChange={e=>setProfile({...profile,description:e.target.value})}/></label>
     <div className="cols"><label>Stage<select value={profile.stage} onChange={e=>setProfile({...profile,stage:e.target.value as Profile["stage"]})}>{["Idea","Pre-seed","Seed","Growth","Not sure"].map(x=><option key={x}>{x}</option>)}</select></label>
     <label>Region fallback {!profile.regionExplicit&&<span className="muted">(auto)</span>}<select value={profile.regionExplicit?profile.region:""} onChange={e=>setProfile(selectProfileRegion(profile,(e.target.value||undefined) as Profile["region"]|undefined))}><optgroup label="Automatic"><option value="">{regions[automaticProfile.region]}</option></optgroup><optgroup label="Set manually">{Object.entries(regions).map(([code,label])=><option value={code} key={code}>{label}</option>)}</optgroup></select></label></div>
     <label>Company country code <span className="muted">(optional)</span><input maxLength={2} pattern="[A-Za-z]{2}" placeholder="e.g. DE" value={profile.companyCountry??""} onChange={e=>setProfile({...profile,companyCountry:e.target.value.toUpperCase()||undefined})}/></label>
     <label>Developer country codes <span className="muted">(optional, up to 8)</span><input maxLength={40} pattern="[A-Za-z]{2}([, ]+[A-Za-z]{2}){0,7}[, ]*" placeholder="e.g. FR, ES" value={teamCountries} onChange={e=>setTeamCountries(e.target.value.toUpperCase())}/></label>
     <label>Company state or region code <span className="muted">(optional)</span><input maxLength={6} pattern="[A-Za-z]{2}-[A-Za-z0-9]{1,3}" placeholder="e.g. US-CA" value={profile.companySubdivision??""} onChange={e=>setProfile({...profile,companySubdivision:e.target.value.toUpperCase()||undefined})}/></label>
     <label>Developer state or region codes <span className="muted">(optional, up to 8)</span><input maxLength={64} placeholder="e.g. GB-SCT, IN-KA" value={teamSubdivisions} onChange={e=>setTeamSubdivisions(e.target.value.toUpperCase())}/></label>
     <label>Sector<input name="sector" required maxLength={80} value={profile.sector} onChange={e=>setProfile({...profile,sector:e.target.value})}/></label>
     <fieldset><legend>Project funding check <span className="muted">(optional)</span></legend>
      <div className="cols"><label>Traction<select value={profile.traction??""} onChange={e=>setProfile({...profile,traction:(e.target.value||undefined) as Profile["traction"]})}><option value="">Not provided</option>{["Prototype","Pilot or users","Revenue"].map(value=><option key={value}>{value}</option>)}</select></label>
      <label>Team size<input type="number" min={1} max={100000} step={1} value={profile.teamSize??""} onChange={e=>setProfile({...profile,teamSize:e.target.value?Number(e.target.value):undefined})}/></label></div>
      <div className="cols"><label>Raise target<input type="number" min={0.01} max={1000000000} step="0.01" value={profile.raiseTarget?.amount??""} onChange={e=>setProfile({...profile,raiseTarget:e.target.value?{amount:Number(e.target.value),currency:raiseCurrency}:undefined})}/></label>
      <label>Target currency<select value={raiseCurrency} onChange={e=>{const currency=e.target.value as typeof raiseCurrency;setRaiseCurrency(currency);if(profile.raiseTarget)setProfile({...profile,raiseTarget:{...profile.raiseTarget,currency}});}}>{["USD","EUR","GBP","INR","AUD","SGD","HKD"].map(value=><option key={value}>{value}</option>)}</select></label></div>
     </fieldset>
     <fieldset><legend>Looking for</legend><div className="choices">{kinds.map(x=><label className="chip" key={x}><input type="checkbox" checked={profile.needs.includes(x)} onChange={e=>setProfile({...profile,needs:e.target.checked?[...profile.needs,x]:profile.needs.filter(n=>n!==x)})}/>{names[x]}</label>)}</div></fieldset>
     {/biotech|medical|health/i.test(profile.sector)&&<fieldset><legend>NIH prerequisites</legend><label className="chip"><input type="checkbox" checked={profile.priorNihAward===true} onChange={e=>setProfile({...profile,priorNihAward:e.target.checked})}/>Prior NIH SBIR/STTR award</label><label className="chip"><input type="checkbox" checked={profile.plansClinicalTrial===true} onChange={e=>setProfile({...profile,plansClinicalTrial:e.target.checked})}/>Planning a clinical trial</label></fieldset>}
     <button name="scan" className="primary" disabled={pending} type="submit">{pending?"Scanning…":"Scan opportunities →"}</button>
     {error&&<p className="error" role="alert">{error}</p>}
     </form>
    </section>}
    <section className="panel results" ref={resultsRef} tabIndex={-1} aria-busy={pending}>
     <div className="section-kicker">02 / DISCOVER</div><div className="result-title"><h2>{shownBundle?"Free builder bundle":"Ranked opportunities"}</h2><span className="muted" aria-live="polite">{resultCount} {shownBundle?"perks":"matches"}</span></div>
     <p className="meta">For {saved.name} <span>·</span> Scanned {formatDate(radar.scannedAt)} UTC</p>
     {!shownBundle&&<ReportSummary score={radar.matches.length?Math.max(...radar.matches.map(m=>m.score)):null} total={radar.matches.length}/>}
     <div className="action-strip">{!sample&&radar.scanId&&<ShareControls key={radar.scanId} scanId={radar.scanId}/>}<SuggestOpportunity/></div>
     {balance&&<p className="muted" aria-live="polite">{balance.remaining} {balance.remaining===1?"analysis":"analyses"} remaining{balance.resetAt?` of ${balance.limit} · Resets ${formatDate(balance.resetAt)} UTC`:balance.inviteRemaining>0?` · Includes ${balance.inviteRemaining} invite credits`:""}.</p>}
     {!sample&&radar.scanId&&radar.matches.length>0&&<AgentAnalysis key={radar.scanId} scanId={radar.scanId} hidden={Boolean(shownBundle)} signedIn={signedIn} balance={balance} onBalance={setBalance}/>}
     {!shownBundle&&<MatchAnalytics radar={radar} initialNow={initialNow}/>}
     {!shownBundle&&radar.projectCheck&&<ProjectCheckReport check={radar.projectCheck}/>}
     {!shownBundle&&<BriefsPanel signedIn={signedIn}/>}
     <nav className="filters" aria-label="Filter opportunities">{(["All",...kinds] as const).map(x=><button type="button" key={x} className={filter===x?"selected":""} aria-pressed={filter===x} onClick={()=>setFilter(x)}>{x==="All"?x:names[x]}</button>)}</nav>
     {radar.warnings.length>0&&<p className="warning">{radar.warnings.join(" · ")}</p>}
     <ul className="rows">{shownBundle ? shownBundle.map(item=><li key={item.id}><FundingLogo id={item.programId??item.id} url={item.url}/><div className="rowmain">
      <div className="rowtag">{item.source}</div><a className="rowtitle" href={item.url} target="_blank" rel="noreferrer">{item.title} ↗</a>
      <p className="rowmeta">{item.eligibility}</p>
     </div></li>) : shown.map(m=>{
     const status=listingStatus(m);
     const cadence=deadlineSummary(m,status);
     return <li key={m.id}><FundingLogo id={m.programId??m.id} url={m.url}/><div className="rowmain">
      <div className="rowtag">{m.kind} · {m.source} · {status}</div>
      <button className="rowtitle" onClick={()=>choose(m)}>{m.title} <span aria-hidden>›</span></button>
      <div className="rowmeta">{m.opensAt&&status==="Forthcoming"&&<span>Opens {formatDate(m.opensAt)}</span>}
       {m.deadline?<span>{m.noticeExpires?"Next due":status==="Late applications"?"On-time deadline":"Due"} {formatDate(m.deadline)}</span>:cadence&&<span>{cadence}</span>}{m.noticeExpires&&<span>Notice expires {formatDate(m.noticeExpires)}</span>}
       {m.amount&&<span>Award ceiling {money(m.amount,m)}</span>}{opportunityLocation(m)&&<span>{opportunityLocation(m)}</span>}<a href={m.url} target="_blank" rel="noreferrer">Source ↗</a>
      </div>{m.regionNote&&<small className="warning">{m.regionNote}</small>}{m.prerequisites?.length?<small className="warning"> {m.prerequisites.join(" · ")}</small>:null}
      {m.kind==="Perks"&&<p className="rowmeta">{m.eligibility}</p>}
      {m.trackRecord&&<TrackRecordCard record={m.trackRecord}/>}
     </div><div className="score"><b>{m.score}%</b><span>FIT</span></div></li>;
    })}</ul>
     {!resultCount&&<p className="empty">{filter==="VC"?"No investor matches for this profile. Product launches aren’t investor opportunities.":"No matches in this view. Try another category or edit your profile."}</p>}
     {!shownBundle&&!!radar.lockedCount&&<div className="explore-unlock"><div><strong>{radar.lockedCount} more {radar.lockedCount===1?"match":"matches"} in this scan</strong><p>Upgrade to see every match, its source, and why it fits.</p></div><Link className="secondary" href="/pricing">Compare plans</Link></div>}
     {!!radar.evidence?.length&&<details><summary>Related past funding ({radar.evidence.length})</summary><ul className="fact-list">{radar.evidence.map(f=><li key={f.id}><a href={f.url} target="_blank" rel="noreferrer">{f.title} ↗</a><small>{f.source} · {f.kind} · Not open for applications</small></li>)}</ul></details>}
    </section>
   </div>
   {digest&&<section className="panel detail" ref={digestRef} tabIndex={-1} aria-label="Newsletter and alerts"><h2>Newsletter and alerts</h2>
    {digestEligible!==true&&<p aria-live="polite">{digestEligible===null?"Checking plan…":"Newsletter and alerts are included with Premium."}</p>}
    {digestEligible===false&&<Link href="/pricing">View Premium ↗</Link>}
    {digestPending&&<div className="action-strip"><span className="muted">Check your inbox to confirm</span><button className="secondary" disabled={digestBusy} onClick={()=>void cancelDigest()}>Cancel request</button></div>}
    {digestError&&<p className="error" role="alert">{digestError}</p>}
    {digestEligible===true&&deliveryPreferences&&<DeliveryPreferences key={JSON.stringify(deliveryPreferences)} initial={deliveryPreferences}/>}
    {digestEligible===true&&<details><summary>Preview your saved radar report</summary><iframe title="Weekly radar preview" sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={digestHtml(saved,radar)}/></details>}
   </section>}
   {selected&&<div className="modal" onClick={()=>setSelected(null)}><section className="panel detail dialog" role="dialog" aria-modal="true" aria-labelledby="listing" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==="Escape")setSelected(null);}}>
    <div className="result-title"><div className="section-kicker">{selected.kind} · {selected.source}</div><button autoFocus className="secondary" onClick={()=>setSelected(null)} aria-label="Close draft">Close ×</button></div>
    <h2 id="listing">{selected.title}</h2><details><summary>Eligibility · more</summary><p className="muted">{selected.eligibility??"Check eligibility at the source."}</p><a href={selected.url} target="_blank" rel="noreferrer">Full eligibility notice ↗</a></details>
    {selected.deadlineNote&&<p className="meta">{selected.deadlineNote}</p>}
    {selected.awardFloor!=null&&<p className="meta">Award floor: {money(selected.awardFloor,selected)}</p>}
    {selected.programFunding&&<p className="meta">Total program funding: {money(selected.programFunding,selected)}</p>}
    <p className="meta">Fetched {formatDate(selected.verifiedAt??selected.fetchedAt)} UTC · <a href={selected.url} target="_blank" rel="noreferrer">Visit source ↗</a></p>
    <hr/><div className="result-title"><h3>Outreach draft</h3>{draft&&<span className="badge">{draft.mode}</span>}</div>
    {!draft&&!draftError&&<p aria-live="polite">Preparing draft…</p>}{draftError&&<p role="alert">{draftError}</p>}
    {draft&&<><p><strong>Why it fits:</strong> {draft.why}</p><p><strong>To:</strong> {selected.contact??"Add a recipient in your mail app"}</p>
     <label className="draft-field">Subject<input value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})}/></label>
     <label className="draft-field">Message<textarea rows={8} value={draft.body} onChange={e=>setDraft({...draft,body:e.target.value})}/></label>
     <div className="intake-actions"><button className="secondary" onClick={copyDraft}>Copy</button><a className="secondary" href={`mailto:${selected.contact??""}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body)}`}>Open in mail ↗</a><span aria-live="polite">{copy}</span></div>
    </>}
   </section></div>}
  </main><footer>STARTFUND <span>·</span> <Link className="secondary nav-link pricing-link" href="/pricing">Pricing ↗</Link> <span>·</span> Fit is a heuristic, not an eligibility decision.</footer>
 </div>;
}
