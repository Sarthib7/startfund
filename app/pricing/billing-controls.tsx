"use client";

import Link from "next/link";
import {useEffect,useRef,useState,type FormEvent} from "react";
import {euWithdrawalConsentText} from "../../lib/billing-consent-text";
import {paidPrices,type PaidPlan,type Plan} from "../../lib/plans";
import {registerSubscribeTool,webmcpAvailable,type SubscribeState} from "./webmcp";
import {billingFallback,requestBilling} from "./billing-request";
import {pickedPlan,shouldRetryBillingStatus} from "./billing-refresh";
import {shouldCelebrate} from "./celebration-logic";
import {Celebration} from "./celebration";
import {PlanCards,type PlanCard} from "./plan-cards";

type BillingStatus={enabled:boolean;mode?:"test"|"live";signedIn:boolean;plan:Plan;pro:boolean;customer:boolean;premiumEnabled:boolean;legacyRestore:boolean;paymentsReady?:boolean};
const statusError="Could not check billing status. Try refreshing this page.";
const celebratedKey="startfund-celebrated-session";
function hasCelebratedSession(session:string,known:string|null){
 if(known===session)return true;
 try{
  return sessionStorage.getItem(celebratedKey)===session;
 }catch{
  return false;
 }
}

export function BillingControls({success=false,cards,current}:{success?:boolean;cards?:readonly PlanCard[];current?:Plan}){
 const [status,setStatus]=useState<BillingStatus>();
 const [error,setError]=useState("");
 const [busy,setBusy]=useState(false);
 const [opening,setOpening]=useState<Plan>();
 const [restore,setRestore]=useState(false);
 const [waiting,setWaiting]=useState(success);
 const [attempt,setAttempt]=useState(0);
 const [confirm,setConfirm]=useState<{plan:PaidPlan;resolve:(ok:boolean)=>void}|null>(null);
 const [euConsent,setEuConsent]=useState(false);
 const confirmRef=useRef<{resolve:(ok:boolean)=>void}|null>(null);
 const statusRef=useRef<SubscribeState|undefined>(undefined);
 const [celebrating,setCelebrating]=useState<PaidPlan|null>(null);
 const confirmedSession=useRef<string|null>(null);
 const celebratedSession=useRef<string|null>(null);

 useEffect(()=>{
  const controller=new AbortController();
  let timer:ReturnType<typeof setTimeout>;
  let checks=0;
  let loading=false;
  const url=new URL(window.location.href);
  const portalReturn=!success&&url.searchParams.get("billing")==="portal";
  const flow=success?"checkout":portalReturn?"portal":null;
  async function load(){
   if(loading)return;
   loading=true;
   clearTimeout(timer);
   try{
    const sessionId=success?url.searchParams.get("session_id"):null;
    if(sessionId){
     const confirmation=await fetch("/api/billing/confirm",{
      method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sessionId}),signal:controller.signal,
     });
     if(!confirmation.ok)throw new Error();
     confirmedSession.current=sessionId;
     url.searchParams.delete("session_id");
     window.history.replaceState(null,"",url);
    }
    const response=await fetch("/api/billing/status",{cache:"no-store",signal:controller.signal});
    if(!response.ok)throw new Error();
    const current:BillingStatus=await response.json();
    if(controller.signal.aborted)return;
    setStatus(current);
    setError(previous=>previous===statusError?"":previous);
    const session=confirmedSession.current;
    if(session&&!hasCelebratedSession(session,celebratedSession.current)&&shouldCelebrate({confirmedSession:session,celebratedSession:celebratedSession.current,status:current})){
     celebratedSession.current=session;
     try{sessionStorage.setItem(celebratedKey,session);}catch{}
     setCelebrating(current.plan==="Premium"?"Premium":"Pro");
    }
    if(shouldRetryBillingStatus(flow,current,++checks))timer=setTimeout(load,2000);
    else setWaiting(false);
   }catch{
    if(!controller.signal.aborted){
     if(shouldRetryBillingStatus(flow,undefined,++checks))timer=setTimeout(load,2000);
     else{setError(statusError);setWaiting(false);}
    }
   }finally{
    loading=false;
   }
  }
  function refreshVisible(){
   if(document.visibilityState==="visible")void load();
  }
  void load();
  if(!success){
   window.addEventListener("focus",refreshVisible);
   document.addEventListener("visibilitychange",refreshVisible);
  }
  return ()=>{
   controller.abort();
   clearTimeout(timer);
   window.removeEventListener("focus",refreshVisible);
   document.removeEventListener("visibilitychange",refreshVisible);
  };
 },[success,attempt]);

 useEffect(()=>{
  statusRef.current=status?{enabled:status.enabled,signedIn:status.signedIn,pro:status.pro,premiumEnabled:status.premiumEnabled,plan:status.plan,paymentsReady:status.paymentsReady}:undefined;
 },[status]);
 // Someone who picked a plan before signing in goes straight on to Stripe, once.
 useEffect(()=>{
  const plan=status&&!success&&pickedPlan(window.location.search,status);
  if(!plan)return;
  const url=new URL(window.location.href);
  url.searchParams.delete("plan");
  window.history.replaceState(null,"",url);
  void open("checkout",plan);
 },[status,success]);
 useEffect(()=>{
  if(!webmcpAvailable(document))return;
  const controller=new AbortController();
  void registerSubscribeTool(document.modelContext,{
   getState:()=>statusRef.current,
   requestConfirm:plan=>{
    const {promise,resolve}=Promise.withResolvers<boolean>();
    confirmRef.current={resolve};
    setEuConsent(false);
    setConfirm({plan,resolve});
    return promise;
   },
   startCheckout:async plan=>{
    const data=await act("checkout",{plan,euWithdrawalConsent:true},false);
    if(data.error)return data;
    if(data.url){window.location.assign(data.url);return {url:data.url};}
    return {error:billingFallback};
   },
  },{signal:controller.signal});
  return ()=>{
   controller.abort();
   confirmRef.current?.resolve(false);
   confirmRef.current=null;
   setConfirm(null);
   setEuConsent(false);
  };
 },[]);

 async function act(action:"checkout"|"portal"|"restore",input:object={},navigate=true){
  setBusy(true);setError("");
  const data=await requestBilling(action,input);
  if(data.error)setError(data.error);
  else if(navigate&&data.url)window.location.assign(data.url);
  else if(action==="restore"){setRestore(false);setAttempt(previous=>previous+1);}
  setBusy(false);
  return data;
 }
 function askCheckout(plan:PaidPlan){
  const {promise,resolve}=Promise.withResolvers<boolean>();
  confirmRef.current={resolve};
  setEuConsent(false);
  setConfirm({plan,resolve});
  return promise;
 }
 async function open(action:"checkout"|"portal",plan:Plan){
  setOpening(plan);
  if(action==="checkout"&&(plan==="Pro"||plan==="Premium")){
   const ok=await askCheckout(plan);
   if(!ok){setOpening(undefined);return;}
   await act("checkout",{plan,euWithdrawalConsent:true});
  }else{
   await act(action,action==="portal"&&plan===active?{}:{plan});
  }
  setOpening(undefined);
 }
 function restorePro(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  const input=new FormData(event.currentTarget).get("proKey");
  void act("restore",{key:input});
 }

 const active=status?.enabled&&status.signedIn?status.plan:current;
 const notReady=status?.enabled&&status.paymentsReady===false;
 function planAction(plan:Plan){
  const button=(action:"checkout"|"portal",label:string)=><button type="button" className={plan==="Pro"?"primary":"secondary"} disabled={busy||!status} onClick={()=>void open(action,plan)}>{opening===plan?"Opening Stripe…":`${label} ↗`}</button>;
  if(active&&active!=="Free")return plan===active?button("portal","Manage billing"):plan==="Free"||status&&!status.premiumEnabled?null:button("portal",`Switch to ${plan}`);
  if(plan==="Free")return null;
  if(status&&(!status.enabled||(plan==="Premium"&&!status.premiumEnabled)))return <p>Not available yet</p>;
  if(notReady)return <button type="button" className={plan==="Pro"?"primary":"secondary"} disabled>Payments open soon</button>;
  if(status&&!status.signedIn)return <Link className={plan==="Pro"?"primary":"secondary"} href={`/login?next=${encodeURIComponent(`/pricing?plan=${plan}`)}`}>Choose {plan}</Link>;
  return button("checkout",`Upgrade to ${plan}`);
 }
 // The cards carry the main actions. This panel is for people with old invoices or an old test subscription.
 const manages=!cards||Boolean(status?.enabled&&status.signedIn&&!status.pro&&(status.customer||status.legacyRestore));

 return <>
  {status?.mode==="test"&&<p className="ws-test" role="note"><strong>Payments are in test mode.</strong> No money moves. Pay with card 4242 4242 4242 4242, any future date and any CVC.</p>}
  {notReady&&(!active||active==="Free")&&<p className="ws-note" role="note">Paid plans open soon. Your free plan keeps working.</p>}
  {cards&&<PlanCards cards={cards} current={active} action={planAction}/>}
  {!cards&&!status&&!error&&<p className="muted" role="status">Checking billing status…</p>}
  {!cards&&status&&!status.enabled&&<p className="badge">Coming soon</p>}
  {manages&&<div className={cards?"panel ws-billing":undefined}>{cards&&<h2>Your subscription</h2>}
  {status?.enabled&&<>
   {!status.signedIn?<Link href="/login?next=/pricing" className="primary nav-link">Sign in to manage billing ↗</Link>:null}
   {status.pro&&!cards?<p className="badge" role="status">{status.plan} is active</p>:
    success&&status.signedIn?<p className="muted" role="status">{waiting?"Waiting for Stripe to confirm your subscription…":"Your subscription hasn’t been confirmed yet."}</p>:null}
   <div className="action-strip">
    {success&&status.signedIn&&!status.pro&&!waiting&&<button className="secondary" onClick={()=>{setWaiting(true);setAttempt(previous=>previous+1);}}>Check again</button>}
    {status.customer&&<button className="secondary" disabled={busy} onClick={()=>void act("portal")}>Manage billing ↗</button>}
    {status.signedIn&&status.legacyRestore&&<button className="secondary" aria-expanded={restore} onClick={()=>setRestore(!restore)}>Restore a test subscription</button>}
    {success&&status.pro&&<><Link className="primary" href="/app">See your matches</Link><Link className="secondary" href="/app/profile">Open your profile</Link></>}
   </div>
   {restore&&<form onSubmit={restorePro}>
    <label>Legacy Pro key<input name="proKey" type="password" required maxLength={50} autoComplete="off"/></label>
    <button className="secondary" disabled={busy}>Attach to my account</button>
    <button className="secondary" type="button" disabled={busy} onClick={()=>void act("restore")}>Restore from original browser instead</button>
   </form>}
  </>}</div>}
  {confirm&&<div className="panel" role="dialog" aria-label="Confirm subscription" style={{maxWidth:"34rem",margin:"1.5rem auto",textAlign:"center"}}>
   <p>Subscribe to {confirm.plan} for ${paidPrices[confirm.plan]} USD per month, including VAT where applicable? The subscription renews monthly until you cancel. Payment happens on Stripe’s hosted checkout page. By subscribing, you agree to the <Link href="/terms">Terms of Service</Link> and <Link href="/refund-policy">Refund Policy</Link>.</p>
   <label className="ws-billing-consent-check">
    <input type="checkbox" checked={euConsent} onChange={e=>setEuConsent(e.target.checked)}/>
    <span>{euWithdrawalConsentText}</span>
   </label>
   <div className="action-strip">
    <button className="primary" disabled={!euConsent} onClick={()=>{confirm.resolve(true);confirmRef.current=null;setConfirm(null);setEuConsent(false);}}>Subscribe and pay</button>
    <button className="secondary" onClick={()=>{confirm.resolve(false);confirmRef.current=null;setConfirm(null);setEuConsent(false);}}>Cancel</button>
   </div>
  </div>}
  {celebrating&&<Celebration plan={celebrating} onClose={()=>setCelebrating(null)}/>}
  {error&&<p className="error" role="alert">{error}</p>}
 </>;
}
