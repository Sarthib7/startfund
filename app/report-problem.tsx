"use client";
import { useState, type FormEvent } from "react";

const problems=["The link doesn’t work","The deadline or amount is wrong","Something else"] as const;

export function ReportProblem({title,url}:{title:string;url:string}){
 const [state,setState]=useState<"idle"|"busy"|"sent">("idle"),[error,setError]=useState("");
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget),detail=String(form.get("detail")??"").trim();
  setState("busy");setError("");
  try{
   const response=await fetch("/api/feedback",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({kind:"ticket",message:`${form.get("problem")}: ${title}${detail?`\n\n${detail}`:""}`,relatedUrl:url,userConsent:true})});
   if(!response.ok)throw new Error(response.status===401?"Sign in to send a report.":response.status===429?"You’ve sent today’s reports. Try again tomorrow.":"We couldn’t send that. Try again.");
   setState("sent");
  }catch(e){setError(e instanceof Error&&e.name==="Error"?e.message:"We couldn’t send that. Try again.");setState("idle");}
 }
 if(!url.startsWith("https://"))return null;
 return <details className="ws-report"><summary>Report a problem</summary>
  {state==="sent"?<p role="status">Thanks. We check reported links first.</p>:<form className="ws-form" onSubmit={event=>void send(event)}>
   <label>What’s wrong?<select name="problem">{problems.map(text=><option key={text}>{text}</option>)}</select></label>
   <label>Details, if you like<textarea name="detail" rows={2} maxLength={1000}/></label>
   <button className="secondary" disabled={state==="busy"}>{state==="busy"?"Sending…":"Send"}</button>
   {error&&<p className="error" role="alert">{error}</p>}
  </form>}
 </details>;
}
