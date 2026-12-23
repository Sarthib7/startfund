"use client";
import {useEffect,useState} from "react";
import type {BriefView} from "../lib/briefs";

// Renders the nightly AI-generated funding briefs (slice 2b). Model output is
// rendered only as React text children (auto-escaped) and never as an href or
// HTML, so a poisoned brief cannot inject markup or a script. The only link is
// the server-side opportunity URL (https-guarded), not anything the model wrote.
export function BriefsPanel({signedIn}:{signedIn:boolean}){
 const [briefs,setBriefs]=useState<BriefView[]|null>(null);
 const [error,setError]=useState("");
 useEffect(()=>{
  if(!signedIn)return;
  let live=true;
  fetch("/api/briefs",{headers:{accept:"application/json"}})
   .then(async response=>{
    if(!live)return;
    if(!response.ok){setError("Briefs are unavailable.");return;}
    const body=await response.json() as {briefs?:BriefView[]};
    setBriefs(Array.isArray(body.briefs)?body.briefs:[]);
   })
   .catch(()=>{if(live)setError("Briefs are unavailable.");});
  return ()=>{live=false;};
 },[signedIn]);
 if(!signedIn)return null;
 return <section className="panel" aria-label="Latest funding briefs">
  <div className="section-kicker">BRIEFS</div>
  <div className="result-title"><h2>Funding briefs</h2></div>
  <p className="meta">Auto-generated summaries of new opportunities — verify before applying.</p>
  {error&&<p className="error" role="alert">{error}</p>}
  {!error&&briefs===null&&<p className="muted">Loading briefs…</p>}
  {!error&&briefs!==null&&briefs.length===0&&<p className="muted">No briefs yet — new ones are generated nightly as opportunities are discovered.</p>}
  {!error&&briefs!==null&&briefs.length>0&&<ul className="rows">{briefs.map(brief=>{
   const url=brief.opportunity?.url;
   const safeUrl=typeof url==="string"&&url.startsWith("https://")?url:null;
   const tag=[brief.opportunity?.kind??brief.source,brief.opportunity?.deadline].filter(Boolean).join(" · ");
   return <li key={`${brief.id}:${brief.source}`}>
    <div className="rowmain">
     <div className="rowtag">{tag}</div>
     {safeUrl
      ?<a className="rowtitle" href={safeUrl} target="_blank" rel="noreferrer">{brief.title} ↗</a>
      :<span className="rowtitle">{brief.title}</span>}
     {brief.summary&&<p className="rowmeta">{brief.summary}</p>}
     {brief.whyRelevant&&<p className="rowmeta"><strong>Why relevant:</strong> {brief.whyRelevant}</p>}
     {brief.nextAction&&<p className="rowmeta"><strong>Next step:</strong> {brief.nextAction}</p>}
     {brief.deadlineNote&&<p className="rowmeta"><strong>Timing:</strong> {brief.deadlineNote}</p>}
    </div>
   </li>;
  })}</ul>}
 </section>;
}
