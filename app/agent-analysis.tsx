"use client";

import Link from "next/link";
import {useState} from "react";
import type {AnalysisBalance} from "../lib/analysis-allowance";
import {jsonHeaders} from "../lib/product-keys";

type Analysis={summary:string;priorities:{id:string;title:string;url:string;reason:string}[];balance:AnalysisBalance};

export function AgentAnalysis({scanId,product,hidden,signedIn,balance,onBalance}:{scanId:string;product?:string;hidden:boolean;signedIn:boolean;balance:AnalysisBalance|null;onBalance:(balance:AnalysisBalance)=>void}){
 const [analysis,setAnalysis]=useState<Analysis>();
 const [busy,setBusy]=useState(false);
 const [error,setError]=useState("");
 const [errorAction,setErrorAction]=useState<"login"|"pricing">();
 async function analyze(){
  setBusy(true);setError("");setErrorAction(undefined);
  try{
   const response=await fetch("/api/agent/analyze",{
    method:"POST",headers:jsonHeaders(product),body:JSON.stringify({scanId}),
   });
   if(response.status===401){setErrorAction("login");throw new Error("Sign in to continue.");}
   const body=await response.json();
   if(body.balance)onBalance(body.balance);
   if(!response.ok){if(body.pricing==="/pricing")setErrorAction("pricing");throw new Error(body.error??"Analysis is unavailable.");}
   setAnalysis(body);
  }catch(e){setError(e instanceof Error?e.message:"Analysis is unavailable.");}
  finally{setBusy(false);}
 }
 return <section hidden={hidden} aria-label="Funding analysis" aria-busy={busy}>
  {!signedIn&&<div className="action-strip"><Link href="/login">Sign in to analyze</Link></div>}
  {signedIn&&!analysis&&errorAction!=="login"&&<div className="action-strip">{balance?.remaining===0?
   <><span className="muted">{balance.resetAt?"Your monthly allowance is used.":"No trial or invite analyses remain."}</span> <Link href="/pricing">View plans</Link></>:
   <><button className="secondary" onClick={()=>void analyze()} disabled={busy}>{busy?"Analyzing…":"Analyze"}</button>
   <span className="muted">Uses one analysis.</span></>}</div>}
  {signedIn&&error&&<p className="error" role="alert">{error} {errorAction==="login"?<Link href="/login">Sign in to analyze</Link>:errorAction==="pricing"?<Link href="/pricing">View plans</Link>:null}</p>}
  {signedIn&&analysis&&<div aria-live="polite"><h3>Analysis</h3><p>{analysis.summary}</p>
   <ul>{analysis.priorities.map((priority,index)=><li key={priority.id+":"+index}><a href={priority.url} target="_blank" rel="noreferrer">{priority.title} ↗</a> — {priority.reason}</li>)}</ul>
  </div>}
 </section>;
}
