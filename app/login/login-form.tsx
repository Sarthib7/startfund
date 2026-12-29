"use client";
import {useEffect,useState,type FormEvent} from "react";

function formatInviteCode(value:string){
 return value.toUpperCase().replace(/[^0-9A-Z]/g,"").slice(0,16).replace(/(.{4})(?=.)/g,"$1-");
}

// The approval email puts the code in the URL fragment (never a query string,
// so it never reaches server logs or a Referer header). Read it client-side
// only, then drop it from the visible URL.
function codeFromFragment(){
 const match=/^#code=([0-9A-Za-z-]{1,19})$/.exec(window.location.hash);
 return match?formatInviteCode(decodeURIComponent(match[1])):null;
}

// The success panel applies to both outcomes of /api/auth/link: a returning or
// invited member gets a magic link, and an unknown email gets the same {ok:true}
// answer. The client cannot tell the two apart, so every sentence is conditional.
export function LoginSuccess(){
 return <section className="login-success" role="status" aria-live="polite" aria-atomic="true">
  <h3 className="login-success-title">
   <svg className="login-success-check" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4.5 10.5 8.2 14 15.5 6.5"/>
   </svg>
   Check your email.
  </h3>
  <p>If your email already has access, a one-time sign-in link is on its way.</p>
  <p>If you are new, that same link creates your account on first sign-in.</p>
  <p className="login-success-note">If a link does not arrive in a few minutes, check your spam folder, then request it again.</p>
 </section>;
}

export function LoginForm({next,inviteOnly,initialEmail=""}:{next:string;inviteOnly:boolean;initialEmail?:string}){
 const [email,setEmail]=useState(initialEmail),[code,setCode]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[sent,setSent]=useState(false),[codeOpen,setCodeOpen]=useState(false);
 useEffect(()=>{
  const fromFragment=codeFromFragment();
  if(fromFragment){
   setCode(fromFragment);setCodeOpen(true);
   history.replaceState(null,"",window.location.pathname+window.location.search);
  }
 },[]);
 async function submit(event:FormEvent){
  event.preventDefault();setBusy(true);setError("");
  try{
   const response=await fetch("/api/auth/link",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,code,next})});
   const body=await response.json().catch(()=>({}));
   if(!response.ok)throw new Error(typeof body.error==="string"?body.error:"Unable to send a sign-in link.");
   setSent(true);
  }catch(error){setError(error instanceof Error?error.message:"Unable to send a sign-in link.");}
  finally{setBusy(false);}
 }
 if(sent)return <><LoginSuccess/><LoginHelp/></>;
 const showCode=inviteOnly||codeOpen;
 return <>
  <form className="login-form setup" onSubmit={submit}>
   <label>Email<input type="email" value={email} onChange={event=>setEmail(event.target.value)} autoComplete="email" maxLength={254} required/></label>
   {showCode
    ?<label>Invite code (if you have one)<input type="text" value={code} onChange={event=>setCode(formatInviteCode(event.target.value))} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX-XXXX-XXXX" maxLength={19}/></label>
    :<button type="button" className="login-code-toggle" onClick={()=>setCodeOpen(true)}>Have an invite code?</button>}
   <button className="primary" disabled={busy||!email.trim()}>{busy?"Sending…":"Email me a sign-in link"}</button>
   <p role="alert">{error}</p>
  </form>
  {inviteOnly&&<p className="auth-alt">No invite yet? Enter your email above and we add you to the list.</p>}
  <LoginHelp/>
 </>;
}

function LoginHelp(){
 return <p className="auth-alt login-help">Sign-in link missing? Check spam, wait a few minutes, then request again. Still stuck? Email <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> from the address you used above.</p>;
}
