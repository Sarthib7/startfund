"use client";
import { useEffect, useState } from "react";

type CopyAction={label:string;value:string;confirmation:string};

// The copy buttons need client state; the section around them is server rendered.
// The confirmation is announced politely but drawn inside the button, so it never
// reserves a line of empty space under the control.
export function SkillCopy({actions}:{actions:CopyAction[]}){
 const [status,setStatus]=useState("");
 const [copied,setCopied]=useState("");
 useEffect(()=>{
  if(!copied)return;
  const timer=setTimeout(()=>setCopied(""),1800);
  return ()=>clearTimeout(timer);
 },[copied]);
 async function copy(action:CopyAction){
  try{
   await navigator.clipboard.writeText(action.value);
   setCopied(action.label);
   setStatus(action.confirmation);
  }catch{
   setStatus(`Copy failed for ${action.label.toLowerCase()}. Select the text and copy it.`);
  }
 }
 return <div className="agent-copy">
  <div className="landing-cta">{actions.map((action,index)=><button key={action.label} type="button" className={index===0?"landing-button dark":"landing-button light"} onClick={()=>copy(action)} aria-label={action.label}>{copied===action.label?"Copied":action.label}</button>)}</div>
  <p className="agent-copy-status" role="status" aria-live="polite">{status}</p>
 </div>;
}
