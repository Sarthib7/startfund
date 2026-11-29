"use client";

import Link from "next/link";
import {useState} from "react";

type Analysis={summary:string;priorities:{id:string;title:string;url:string;reason:string}[];creditsRemaining?:number};

export function AgentAnalysis({scanId,hidden}:{scanId:string;hidden:boolean}){
 const [analysis,setAnalysis]=useState<Analysis>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [pricing,setPricing]=useState(false);
 async function analyze(){
  setBusy(true);setError("");setPricing(false);
  try{
   const response=await fetch("/api/agent/analyze",{
    method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({scanId}),
   });
   const body=await response.json();
   if(!response.ok){setPricing(body.pricing==="/pricing");throw new Error(body.error??"Analysis is unavailable.");}
   setAnalysis(body);
  }catch(e){setError(e instanceof Error?e.message:"Analysis is unavailable.");}
  finally{setBusy(false);}
 }
 return <section hidden={hidden} aria-label="Haiku funding analysis" aria-busy={busy}>
  {!analysis&&<div className="action-strip"><button className="secondary" onClick={()=>void analyze()} disabled={busy}>{busy?"Analyzing…":"Analyze with Haiku"}</button>
   <span className="muted">Uses one starter credit on Free.</span></div>}
  {error&&<p className="error" role="alert">{error} {pricing&&<Link href="/pricing">View plans</Link>}</p>}
  {analysis&&<div aria-live="polite"><h3>Haiku analysis</h3><p>{analysis.summary}</p>
   <ul>{analysis.priorities.map((priority,index)=><li key={priority.id+":"+index}><a href={priority.url} target="_blank" rel="noreferrer">{priority.title} ↗</a> — {priority.reason}</li>)}</ul>
   {analysis.creditsRemaining!==undefined&&<p className="muted">{analysis.creditsRemaining} starter analyses remaining.</p>}
  </div>}
 </section>;
}
