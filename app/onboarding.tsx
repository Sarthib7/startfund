"use client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Profile } from "../lib/domain";
import { blankProfile } from "../lib/blank-profile";
import { ProfileForm, readWebsite } from "./profile-form";

export function Onboarding({pending,error,scansPerDay,cancelAdding,onSubmit}:{cancelAdding?:string;pending:boolean;error:string;scansPerDay:number;onSubmit:(profile:Profile)=>void}){
 const [start,setStart]=useState<"website"|"idea">("website");
 const [website,setWebsite]=useState(""),[idea,setIdea]=useState("");
 const [reading,setReading]=useState(false),[message,setMessage]=useState("");
 const [draft,setDraft]=useState<{profile:Profile;from:"website"|"idea"|"blank"}|null>(null);
 const heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{if(draft){heading.current?.focus({preventScroll:true});window.scrollTo({top:0});}},[draft]);
 async function lookUp(event:FormEvent){
  event.preventDefault();setReading(true);setMessage("");
  const result=await readWebsite(website.trim());
  setReading(false);
  if("profile" in result)setDraft({profile:result.profile,from:"website"});
  else setMessage(result.message);
 }
 function describe(event:FormEvent){
  event.preventDefault();
  setDraft({profile:{...blankProfile,name:"My idea",description:idea.trim(),stage:"Idea"},from:"idea"});
 }
 // Leaving is always safe: nothing is saved before the search is done.
 const cancel=cancelAdding&&!pending&&<p><Link href="/app">Cancel and go back to {cancelAdding}</Link></p>;
 if(draft)return <section className="ws-start">
  <button type="button" className="ws-back" onClick={()=>setDraft(null)}>← Back</button>
  <h1 ref={heading} tabIndex={-1}>{draft.from==="blank"?"Tell us about your product":"Check the details"}</h1>
  <p className="ws-lead">{draft.from==="website"?"This is what we found on your website. Correct anything that’s off.":
   draft.from==="idea"?"Add your field and country. You can change everything later.":"Only the first few questions are needed. You can change everything later."}</p>
  <div className="panel"><ProfileForm initial={draft.profile} pending={pending} error={error} submitLabel="Find my funding" note={`You can search ${scansPerDay} times a day on your plan.`} onSubmit={onSubmit}/></div>
  {cancel}
 </section>;
 return <section className="ws-start">
  <h1>{cancelAdding?"Which product do you want to add?":"Which product do you want to monitor funding for?"}</h1>
  <p className="ws-lead">{cancelAdding?"It gets its own matches and updates. You can switch between your products at any time without searching again.":
   "Start with one startup, product or idea. We compare it with grants, programs and investors from official sources, then explain which ones fit."}</p>
  <div className="panel">
   <div className="ws-switch" role="group" aria-label="How do you want to start?">
    <button type="button" aria-pressed={start==="website"} onClick={()=>setStart("website")}>I have a website</button>
    <button type="button" aria-pressed={start==="idea"} onClick={()=>setStart("idea")}>I just have an idea</button>
   </div>
   {start==="website"?<form className="ws-form" onSubmit={lookUp}>
    <label>Your website<input required maxLength={240} inputMode="url" autoCapitalize="none" autoComplete="url" spellCheck={false} placeholder="yourcompany.com" value={website} onChange={e=>setWebsite(e.target.value)}/>
     <small>We read the public pages to fill in your details. You check them before we search.</small></label>
    {message&&<p className="error" role="alert">{message}</p>}
    <div className="ws-form-end"><button className="primary" disabled={reading}>{reading?"Reading your website…":"Read my website"}</button></div>
   </form>:<form className="ws-form" onSubmit={describe}>
    <label>Your idea in a sentence or two<textarea required rows={4} maxLength={400} placeholder="An app that helps small bakeries sell what’s left at the end of the day." value={idea} onChange={e=>setIdea(e.target.value)}/>
     <small>Say what it does and who it helps. You don’t need a company yet.</small></label>
    <div className="ws-form-end"><button className="primary">Continue</button></div>
   </form>}
  </div>
  <p><button type="button" className="ws-link" onClick={()=>setDraft({profile:blankProfile,from:"blank"})}>Fill in the details myself</button></p>
  {cancel}
 </section>;
}
