import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accountCallback, readAccount, registrationMode } from "../../lib/accounts";
import { BrandMark } from "../brand-mark";
import { LoginForm } from "./login-form";

export const dynamic="force-dynamic";
export const metadata={title:"Sign in - Startfund",robots:{index:false,follow:false}};

export default async function Login({searchParams}:{searchParams:Promise<{next?:string|string[];error?:string|string[]}>}){
 const params=await searchParams;
 const next=accountCallback(Array.isArray(params.next)?params.next[0]:params.next);
 if(await readAccount(await headers()))redirect(next);
 const inviteOnly=registrationMode()==="invite";
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link><Link className="auth-access" href="/pricing">Pricing</Link></header>
  <main className="auth-main">
   <section className="auth-intro">
    <p className="eyebrow"><span className="live"/> FREE FIRST SCAN</p>
    <h1>Find the funding your startup is missing.</h1>
    <p>Sign in once. Scan your funding matches. Keep the pipeline current with paid monitoring.</p>
    <ul className="auth-proof"><li>One personalized scan is free.</li><li>Results stay linked to your email account.</li><li>{inviteOnly?"New accounts use an invite code.":"No password or invitation is required."}</li></ul>
   </section>
   <section className="auth-card" aria-labelledby="signin-title">
    <div className="auth-card-head"><p className="eyebrow">SIGN IN</p><h2 id="signin-title">Continue with email</h2><p>{inviteOnly?"New accounts need an invite code. Returning members only need their email.":"Enter your email. We will send a secure one-time link. The link expires in 10 minutes."}</p></div>
    {params.error&&<p role="alert">That sign-in link is invalid or no longer available. Request a new link.</p>}
    <LoginForm next={next}/>
    {inviteOnly&&<p className="auth-alt">Need an invite? <Link href="/#waitlist">Join the waitlist</Link>.</p>}
   </section>
  </main>
 </div>;
}
