import Link from "next/link";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { accountCallback, oauthAuthorizePath, readAccount, registrationMode } from "../../lib/accounts";
import { BrandMark } from "../brand-mark";
import { LoginForm } from "./login-form";

export const dynamic="force-dynamic";
export const metadata={title:"Sign in - Startfund",robots:{index:false,follow:false}};

export default async function Login({searchParams}:{searchParams:Promise<{next?:string|string[];error?:string|string[];email?:string|string[]}>}){
 const params=await searchParams;
 // An OAuth authorization request arrives as a signed query with no `next`.
 // Send the browser back to /authorize after sign-in instead of /app.
 const next=accountCallback(oauthAuthorizePath(params) ?? (Array.isArray(params.next)?params.next[0]:params.next));
 if(await readAccount(await headers()))redirect(next);
 const inviteOnly=registrationMode()==="invite";
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link><Link className="auth-access" href="/">Home</Link></header>
  <main className="auth-main">
   <section className="auth-intro">
    <p className="eyebrow"><span className="live"/> STARTFUND</p>
    <h1>Find funding for what you’re building.</h1>
    <p>We’ll email you a sign-in link. There’s no password to remember.</p>
   </section>
   <section className="auth-card" aria-labelledby="signin-title">
    <div className="auth-card-head"><p className="eyebrow">SIGN IN</p><h2 id="signin-title">Sign in or create an account</h2><p>{inviteOnly?"New accounts need an invite code. If you already have an account, you only need your email.":"Free to start, whether you have a company or just an idea."}</p></div>
    {params.error&&<p role="alert">That sign-in link is invalid or no longer available. Request a new link.</p>}
    <LoginForm next={next} inviteOnly={inviteOnly} initialEmail={Array.isArray(params.email)?params.email[0]??"":params.email??""}/>
   </section>
  </main>
 </div>;
}
