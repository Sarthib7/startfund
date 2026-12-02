"use client";
import { useState } from "react";

type CopyAction={label:string;value:string;confirmation:string};

// The copy buttons need client state; the section around them is server rendered.
export function SkillCopy({actions}:{actions:CopyAction[]}){
 const [status,setStatus]=useState("");
 async function copy(action:CopyAction){
  try{
   await navigator.clipboard.writeText(action.value);
   setStatus(action.confirmation);
  }catch{
   setStatus(`Copy failed for ${action.label.toLowerCase()}. Select the text and copy it.`);
  }
 }
 return <div className="agent-copy">
  <div className="landing-cta">{actions.map((action,index)=><button key={action.label} type="button" className={index===0?"landing-button dark":"landing-button light"} onClick={()=>copy(action)}>{action.label}</button>)}</div>
  <p className="agent-copy-status" role="status" aria-live="polite">{status}</p>
 </div>;
}
