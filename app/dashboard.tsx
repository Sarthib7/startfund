"use client";
import { useEffect, useRef, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { kinds, regions, type Match, type Opportunity, type Profile, type Radar } from "../lib/domain";
import { countryName } from "../lib/countries";
import { dateFigure, fitLabels, fitLevel, formatDate, formatMoney, kindLabels, needNames, rowAmountFigure, withCountedAmounts } from "../lib/match-copy";
import { dateGroups, fitSignals, sortMatches, sortNames, type Sort } from "../lib/match-insights";
import { moneyList, type Potential } from "../lib/potential";
import { plans, type Plan } from "../lib/plans";
import { jsonHeaders, newProduct } from "../lib/product-keys";
import type { AnalysisBalance } from "../lib/analysis-allowance";
import { AgentAnalysis } from "./agent-analysis";
import { BriefsPanel } from "./briefs-panel";
import { FundingLogo } from "./funding-logo";
import { FitMeter, SignalMark } from "./fit";
import { Figures } from "./figures";
import { Insights } from "./insights";
import { MatchDialog } from "./match-dialog";
import { Onboarding } from "./onboarding";
import { CountryChoice, HowWeCount, PotentialBreakdown } from "./potential";
import { ProfileForm, readWebsite } from "./profile-form";
import { ProjectCheckReport } from "./project-check-report";
import { ShareControls } from "./share-controls";
import { SuggestOpportunity } from "./suggest-opportunity";

export const views={matches:"Matches",insights:"Insights",report:"Report",briefs:"New funding"} as const;
export type View=keyof typeof views;
const place=(profile:Profile)=>profile.companyCountry?countryName(profile.companyCountry):profile.region&&profile.region!=="Other"?regions[profile.region]:null;

function EditDialog({profile,pending,error,scansPerDay,onSubmit,onClose}:{profile:Profile;pending:boolean;error:string;scansPerDay:number;onSubmit:(profile:Profile)=>void;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [initial,setInitial]=useState({profile,version:0});
 const [website,setWebsite]=useState(""),[reading,setReading]=useState(false),[message,setMessage]=useState("");
 useEffect(()=>{dialog.current?.showModal();},[]);
 async function lookUp(event:FormEvent){
  event.preventDefault();setReading(true);setMessage("");
  const result=await readWebsite(website.trim());
  setReading(false);
  if("profile" in result){setInitial(({version})=>({profile:result.profile,version:version+1}));setMessage("Filled in from your website. Check the details, then save.");}
  else setMessage(`${result.message} Nothing below was changed.`);
 }
 return <dialog ref={dialog} className="ws-dialog" aria-labelledby="edit-title" onClose={onClose}>
  <div className="ws-dialog-body">
   <div className="ws-dialog-head"><h2 id="edit-title">Your details</h2><button type="button" className="secondary" onClick={()=>dialog.current?.close()}>Close</button></div>
   <div><details><summary>Fill in from a website</summary><form className="ws-inline" onSubmit={lookUp}><label>Website<input required maxLength={240} inputMode="url" autoCapitalize="none" spellCheck={false} placeholder="yourcompany.com" value={website} onChange={e=>setWebsite(e.target.value)}/></label><button className="secondary" disabled={reading}>{reading?"Reading…":"Read website"}</button></form></details>
   <p role="status" className="meta">{message}</p></div>
   <ProfileForm key={initial.version} initial={initial.profile} pending={pending} error={error} submitLabel="Save and search again" note={`Uses 1 of your ${scansPerDay} searches per day.`} onSubmit={onSubmit}/>
  </div>
 </dialog>;
}

function MatchRow({match,now,stage,potential,onOpen}:{match:Match;now:string;stage:Profile["stage"];potential?:Potential;onOpen:()=>void}){
 const level=fitLevel(match.score);
 return <li className="ws-match">
  <FundingLogo id={match.programId??match.id} url={match.url} compact/>
  <div className="ws-match-main">
   <p className="ws-kind">{kindLabels[match.kind]}</p>
   <h3><button type="button" onClick={onOpen}>{match.title}</button></h3>
   <ul className="ws-marks">{fitSignals(match,stage,1).map(({key,state,text})=><li key={key} data-state={state}><SignalMark state={state}/>{text}</li>)}</ul>
  </div>
  <Figures amount={rowAmountFigure(match,potential)} date={dateFigure(match,now)}/>
  <div className={`ws-score ws-score-${level}`}><p><strong>{match.score}</strong><span>{fitLabels[level]}</span></p><FitMeter score={match.score}/></div>
 </li>;
}

function Summary({matches,locked,now,onOpen}:{matches:Match[];locked:number;now:string;onOpen:(match:Match)=>void}){
 const strong=matches.filter(match=>fitLevel(match.score)==="strong").length,{dated:[next],anytime}=dateGroups(matches,now),date=next&&dateFigure(next,now);
 return <ul className="ws-brief">
  <li><strong>{strong}</strong> {strong===1?"strong fit":"strong fits"} of {matches.length}{locked?" shown":""}</li>
  {anytime.length>0&&<li><strong>{anytime.length}</strong> open any time</li>}
  {next&&date&&<li>Next deadline <strong className={date.soon?"ws-soon":undefined}>{date.value.replace(/, \d{4}$/,"")}</strong> <button type="button" className="ws-link" onClick={()=>onOpen(next)}>{next.title}</button></li>}
 </ul>;
}

export default function Dashboard({product,cancelAdding,initialProfile,initialRadar,initialSample,initialNow,signedIn,initialBalance,plan,initialView="matches",initialMatch}:{product?:string;cancelAdding?:string;initialProfile:Profile;initialRadar:Radar;initialSample:boolean;initialNow:string;signedIn:boolean;initialBalance:AnalysisBalance|null;plan:Plan;initialView?:View;initialMatch?:string}){
 const [profile,setProfile]=useState(initialProfile),[radar,setRadar]=useState(initialRadar);
 // True until the visitor has a profile of their own.
 const [isNew,setIsNew]=useState(initialSample);
 const [balance,setBalance]=useState(initialBalance);
 const [view,setView]=useState<View>(initialView),[filter,setFilter]=useState<"All"|(typeof kinds)[number]>("All");
 const [sort,setSort]=useState<Sort>("fit");
 const [editing,setEditing]=useState(false),[selected,setSelected]=useState<Match|null>(()=>withCountedAmounts(initialRadar.matches,initialRadar.potential).find(match=>match.id===initialMatch)??null);
 const [pending,setPending]=useState(false),[error,setError]=useState("");
 const [bundle,setBundle]=useState<Opportunity[]|null>(null),[bundleBusy,setBundleBusy]=useState(false),[bundleError,setBundleError]=useState("");
 const heading=useRef<HTMLHeadingElement>(null),mounted=useRef(false);
 const router=useRouter(),[opening,open]=useTransition();
 useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
 const limits=plans[plan];
 const balanceLine=balance&&<p className="meta" aria-live="polite">{balance.remaining} {balance.remaining===1?"analysis":"analyses"} remaining{balance.resetAt?` of ${balance.limit} · Resets ${formatDate(balance.resetAt)} UTC`:balance.inviteRemaining>0?` · Includes ${balance.inviteRemaining} invite credits`:""}.</p>;

 function show(next:View){
  setView(next);
  window.history.replaceState(null,"",next==="matches"?"/app":`/app?view=${next}`);
 }
 async function scan(input:Profile){
  setPending(true);setError("");
  try{
   const response=await fetch("/api/radar",{method:"POST",headers:jsonHeaders(product),body:JSON.stringify(input)});
   const data=await response.json();
   if(!response.ok)throw new Error((data.error??"The search didn’t finish. Try again.")+(response.status===429&&data.pricing?" See Plans for higher limits.":""));
   // The side panel shows each product's name and last check, also when the person has gone to another page meanwhile.
   if(!mounted.current){router.refresh();return;}
   if(product===newProduct){
    document.getElementById("content")?.focus();
    open(()=>{router.replace("/app");router.refresh();});
    return;
   }
   if(product)router.refresh();
   setProfile(input);setRadar(data);setIsNew(false);setEditing(false);setFilter("All");setBundle(null);show("matches");
   requestAnimationFrame(()=>{window.scrollTo({top:0});heading.current?.focus({preventScroll:true});});
  }catch(e){setError(e instanceof Error?e.message:"The search didn’t finish. Try again.");}
  finally{setPending(false);}
 }
 async function loadBundle(){
  setBundleBusy(true);setBundleError("");
  try{
   const {email:_email,...bundleProfile}=profile;
   const response=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"builder_bundle",profile:bundleProfile})});
   const data=await response.json();
   if(!response.ok)throw new Error(data.error??"We couldn’t load the list. Try again.");
   setBundle(data);
  }catch(e){setBundleError(e instanceof Error?e.message:"We couldn’t load the list. Try again.");}
  finally{setBundleBusy(false);}
 }

 if(isNew)return <><Onboarding cancelAdding={cancelAdding} pending={pending||opening} error={error} scansPerDay={limits.scan} onSubmit={scan}/>{!!balance?.inviteRemaining&&<div className="ws-start">{balanceLine}</div>}</>;

 const {potential}=radar,matches=withCountedAmounts(radar.matches,potential),main=potential?.needsCountry?null:potential?.main,fitting=potential&&!potential.needsCountry?potential.unpublished:0,locked=radar.lockedCount??0,total=matches.length+locked;
 const shown=sortMatches(matches.filter(match=>filter==="All"||match.kind===filter),sort,initialNow);
 const filters=(["All",...kinds] as const).map(kind=>({kind,count:kind==="All"?matches.length:matches.filter(match=>match.kind===kind).length}))
  .filter(({kind,count})=>count>0||kind==="All"||kind==="Perks");
 return <>
  <div className="ws-head">
   <div><h1 ref={heading} tabIndex={-1} className={main?"ws-total":undefined}>{main?<>You could apply for up to <strong>{formatMoney(main.total,main.currency)}</strong></>:
     potential?.needsCountry?`How much could ${profile.name} apply for?`:fitting?`${fitting} ${fitting===1?"place fits":"places fit"} ${profile.name}`:`Funding for ${profile.name}`}</h1>
    {main&&potential&&potential.others.length>0&&<p className="ws-also">and up to {moneyList(potential.others)}, kept separate because we don’t convert currencies</p>}
    {!!potential?.lockedContribution?.length&&<p className="ws-also">Plus up to {moneyList(potential.lockedContribution)} from locked matches on a paid plan</p>}
    <p className="ws-lead" suppressHydrationWarning>{main&&<strong>{profile.name}{", "}</strong>}{[profile.sector,profile.stage==="Not sure"?null:profile.stage==="Idea"?"Idea stage":profile.stage,place(profile)].filter(Boolean).join(", ")}</p></div>
   <button type="button" className="secondary" onClick={()=>{setError("");setEditing(true);}}>Edit details</button>
  </div>
  {potential&&<>
   {potential.needsCountry&&<CountryChoice profile={profile} potential={potential} pending={pending} error={editing?"":error} scansPerDay={limits.scan} onSubmit={scan}/>}
   {!potential.needsCountry&&<PotentialBreakdown potential={potential}/>}
   <div className="ws-sum">
    {!potential.needsCountry&&<p>{[main?"You won’t get all of it, but you can apply for each part.":fitting?"They don’t publish an amount we can add up. You’ll find more on the official pages.":"",potential.note,
      main&&fitting?`${fitting===1?"One more match doesn’t say how much it gives, so it isn’t":`${fitting} more matches don’t say how much they give, so they aren’t`} in this number.`:""].filter(Boolean).join(" ")}
     {potential.needsStage&&<> <button type="button" className="ws-link" onClick={()=>{setError("");setEditing(true);}}>Add your stage</button> to check programs that only take some stages.</>}</p>}
    {(potential.main||potential.credits.count>0||potential.notCounted.count>0)&&<HowWeCount potential={potential}/>}
   </div></>}
  <nav className="ws-views" aria-label="Your funding">{(Object.keys(views) as View[]).map(key=><button type="button" key={key} aria-current={view===key?"page":undefined} onClick={()=>show(key)}>{views[key]}</button>)}</nav>

  {view==="matches"&&<section aria-label="Matches" aria-busy={pending}>
   {matches.length>0&&<Summary matches={matches} locked={locked} now={initialNow} onOpen={setSelected}/>}
   {matches.length>0&&<div className="ws-toolbar"><div className="ws-filters" role="group" aria-label="Show">{filters.map(({kind,count})=><button type="button" key={kind} aria-pressed={filter===kind} onClick={()=>setFilter(kind)}>{kind==="All"?"All":needNames[kind]}{count>0&&<span>{count}</span>}</button>)}</div>
    {shown.length>1&&<label className="ws-sort">Sort by<select value={sort} onChange={event=>setSort(event.target.value as Sort)}>{(Object.keys(sortNames) as Sort[]).map(key=><option key={key} value={key}>{sortNames[key]}</option>)}</select></label>}</div>}
   {shown.length>0&&<><div className="ws-columns" aria-hidden="true"><span>Opportunity</span><span>Amount</span><span>Deadline</span><span>Fit</span></div>
    <ul className="ws-matches panel">{shown.map(match=><MatchRow key={match.id} match={match} now={initialNow} stage={profile.stage} potential={potential} onOpen={()=>setSelected(match)}/>)}</ul></>}
   {!matches.length&&<div className="panel ws-empty"><h2>Nothing fits these details yet</h2><p>Try a broader field, add your country, or look for more kinds of funding.</p><button type="button" className="primary" onClick={()=>setEditing(true)}>Edit details</button></div>}
   {filter==="Perks"&&<div className="panel ws-bundle"><h2>Free tools and credits</h2>
    {!bundle&&<><p>Cloud credits, free tiers and startup offers you can claim now. These aren’t cash.</p><button type="button" className="secondary" disabled={bundleBusy} onClick={()=>void loadBundle()}>{bundleBusy?"Loading…":"Show the full list"}</button></>}
    {bundle&&<ul>{bundle.map(item=><li key={item.id}><FundingLogo id={item.programId??item.id} url={item.url}/><div><a href={item.url} target="_blank" rel="noreferrer">{item.title} ↗</a><p className="meta">{item.eligibility}</p></div></li>)}</ul>}
    {bundleError&&<p className="error" role="alert">{bundleError}</p>}
   </div>}
   {locked>0&&<aside className="ws-more"><p><strong>{locked} more {locked===1?"match":"matches"} for you</strong><br/>Paid plans show every match and why it fits.</p><Link className="secondary" href="/pricing">See plans</Link></aside>}
   <p className="ws-note">A fit isn’t a promise. Always confirm the rules on the official page. Checked {formatDate(radar.scannedAt)}.</p>
   {radar.warnings.length>0&&<details className="ws-quiet"><summary>Some sources are still updating, so a few listings may be missing</summary><ul>{radar.warnings.map(text=><li key={text}>{text}</li>)}</ul></details>}
   <div className="ws-suggest"><p>Know a program that’s missing?</p><SuggestOpportunity/></div>
  </section>}

  {view==="insights"&&<section aria-label="Insights"><Insights matches={matches} locked={locked} profile={profile} now={initialNow} onOpen={setSelected} onEdit={()=>{setError("");setEditing(true);}}/></section>}

  {view==="report"&&<section className="ws-stack" aria-label="Report">
   {radar.projectCheck&&<div className="panel"><ProjectCheckReport check={radar.projectCheck}/></div>}
   {radar.scanId&&matches.length>0&&<div className="panel"><h2>AI analysis</h2><p className="meta">A short written summary of your matches and which to look at first.</p>
    <AgentAnalysis key={radar.scanId} product={product} scanId={radar.scanId} hidden={false} signedIn={signedIn} balance={balance} onBalance={setBalance}/>{balanceLine}</div>}
   {radar.scanId&&<div className="panel"><h2>Share this report</h2><p className="meta">Send a read-only page to a co-founder, mentor or advisor.</p><ShareControls key={radar.scanId} product={product} scanId={radar.scanId}/></div>}
   {!!radar.evidence?.length&&<details className="panel"><summary>Related past funding ({radar.evidence.length})</summary><p className="meta">Who was funded before for similar work. These aren’t open for applications.</p><ul className="fact-list">{radar.evidence.map(fact=><li key={fact.id}><a href={fact.url} target="_blank" rel="noreferrer">{fact.title} ↗</a><small>{fact.source}, {fact.kind.toLowerCase()}</small></li>)}</ul></details>}
  </section>}

  {view==="briefs"&&(signedIn?<BriefsPanel signedIn/>:<div className="panel"><p>Sign in with your email to read summaries of new funding.</p><Link className="secondary" href="/login?next=/app">Sign in</Link></div>)}

  {editing&&<EditDialog profile={profile} pending={pending} error={error} scansPerDay={limits.scan} onSubmit={scan} onClose={()=>setEditing(false)}/>}
  {selected&&<MatchDialog key={selected.id} product={product} match={selected} now={initialNow} stage={profile.stage} draftsPerDay={limits.draft} onClose={()=>{setSelected(null);show(view);}}/>}
 </>;
}
