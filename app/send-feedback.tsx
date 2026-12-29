"use client";
import {useState,type FormEvent} from "react";

// Global in-product feedback for signed-in workspace users. Listing-level
// "Report a problem" stays separate; this is for account, billing, and sign-in help.
export function SendFeedback({compact=false}:{compact?:boolean}){
 const [open,setOpen]=useState(false),[state,setState]=useState<"idle"|"busy"|"sent">("idle"),[error,setError]=useState(""),[ticketId,setTicketId]=useState("");
 async function send(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const form=new FormData(event.currentTarget);
  const message=String(form.get("message")??"").trim();
  if(!message){setError("Write a short message.");return;}
  setState("busy");setError("");
  try{
   const response=await fetch("/api/feedback",{method:"POST",headers:{"content-type":"application/json"},
    body:JSON.stringify({kind:"feedback",message,userConsent:true})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(response.status===401?"Sign in to send feedback.":response.status===429?"You’ve sent today’s feedback. Try again tomorrow.":typeof body.error==="string"?body.error:"We couldn’t send that. Try again.");
   setTicketId(typeof body.ticketId==="string"?body.ticketId:"");
   setState("sent");
  }catch(e){setError(e instanceof Error?e.message:"We couldn’t send that. Try again.");setState("idle");}
 }
 return <div className={compact?"ws-feedback ws-feedback-compact":"ws-feedback"}>
  <button type="button" className="secondary" aria-expanded={open} onClick={()=>setOpen(value=>!value)}>{compact?"Feedback":"Send feedback"}</button>
  {open&&<div className="ws-feedback-panel" role="region" aria-label="Send feedback">
   {state==="sent"?<p role="status">Thanks{ticketId?<> — reference <code>{ticketId}</code></>:null}. We review these in the operator queue.</p>:
   <form className="ws-form" onSubmit={event=>void send(event)}>
    <label>How can we help?<textarea name="message" rows={4} maxLength={4000} required/></label>
    <p className="ws-feedback-note">Stored on your account and emailed to the Startfund operator. Do not include passwords or payment card numbers.</p>
    <button className="secondary" disabled={state==="busy"}>{state==="busy"?"Sending…":"Send"}</button>
    {error&&<p className="error" role="alert">{error}</p>}
   </form>}
  </div>}
 </div>;
}
