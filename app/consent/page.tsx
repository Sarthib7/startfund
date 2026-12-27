import {verifyOAuthQueryParams} from "@better-auth/oauth-provider";
import Link from "next/link";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {accountAuth,readAccount} from "../../lib/accounts";
import {BrandMark} from "../brand-mark";
import {decideConsent} from "./actions";

export const dynamic="force-dynamic";
export const metadata={title:"Authorize app - Startfund",robots:{index:false,follow:false}};

type SearchParams=Record<string,string|string[]|undefined>;

// Rebuild the signed query exactly as the provider sent it: only parameters the
// signature covers, so this page's own parameters do not break the check.
function signedQuery(params:SearchParams){
 const all=new URLSearchParams();
 for(const [key,value] of Object.entries(params))
  for(const item of Array.isArray(value)?value:[value]) if(typeof item==="string") all.append(key,item);
 const covered=new Set(["sig","ba_param",...all.getAll("ba_param")]);
 return new URLSearchParams([...all].filter(([key])=>covered.has(key))).toString();
}

function hostOf(value:string|null){
 if(!value)return null;
 try{return new URL(value).host||value;}catch{return value;}
}

const scopeText:Record<string,string>={
 openid:"Know which Startfund account is yours",
 profile:"See your account name",
 offline_access:"Stay connected after you close it",
 "mcp:tools":"Use Startfund’s tools for you, within your plan’s limits",
};

function InvalidRequest(){
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link></header>
  <main className="auth-main">
   <section className="auth-intro">
    <p className="eyebrow"><span className="live"/> AUTHORIZE</p>
    <h1>This request cannot be verified.</h1>
    <p>The authorization request is invalid or has expired. Start again from the app you were connecting.</p>
   </section>
   <section className="auth-card">
    <div className="auth-card-head"><p className="eyebrow">AUTHORIZE</p><h2>Nothing was shared.</h2><p>No access was granted.</p></div>
    <p className="auth-alt"><Link href="/app">Return to Startfund</Link></p>
   </section>
  </main>
 </div>;
}

export default async function Consent({searchParams}:{searchParams:Promise<SearchParams>}){
 const query=signedQuery(await searchParams);
 const auth=await accountAuth();
 if(!auth)return <InvalidRequest/>;
 const {secret}=await auth.$context;
 if(!(await verifyOAuthQueryParams(query,secret)))return <InvalidRequest/>;
 const requestHeaders=await headers();
 if(!(await readAccount(requestHeaders)))redirect("/login");
 const signed=new URLSearchParams(query);
 const clientId=signed.get("client_id")??"";
 const redirectUri=signed.get("redirect_uri");
 const scopes=(signed.get("scope")??"").split(" ").filter(Boolean);
 let clientName=clientId;
 try{
  const client=await auth.api.getOAuthClientPublic({query:{client_id:clientId},headers:requestHeaders});
  clientName=client.client_name||clientId;
 }catch{}
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link><Link className="auth-access" href="/app">Back to Startfund</Link></header>
  <main className="auth-main">
   <section className="auth-intro">
    <p className="eyebrow"><span className="live"/> AUTHORIZE</p>
    <h1>Allow this app to act for you?</h1>
    <p>{clientName} wants to connect to Startfund with your account. Check what it asks for before you decide.</p>
   </section>
   <section className="auth-card" aria-labelledby="consent-title">
    <div className="auth-card-head">
     <p className="eyebrow">AUTHORIZE</p>
     <h2 id="consent-title">{clientName}</h2>
     <p>{hostOf(redirectUri)?<>Sends you back to <b>{hostOf(redirectUri)}</b>.</>:"No redirect target was provided."}</p>
     {clientId.startsWith("https://")&&hostOf(clientId)&&<p>Client identified by {hostOf(clientId)}.</p>}
    </div>
    <p>It’s asking to:</p>
    <ul className="auth-scopes">
     {scopes.map(scope=><li key={scope}>{scopeText[scope]??<code>{scope}</code>}</li>)}
    </ul>
    <form action={decideConsent}>
     <input type="hidden" name="oauth_query" value={query}/>
     <input type="hidden" name="scope" value={scopes.join(" ")}/>
     <div style={{display:"flex",gap:"10px"}}>
      <button className="primary" type="submit" name="decision" value="accept">Allow</button>
      <button className="secondary" type="submit" name="decision" value="deny">Deny</button>
     </div>
    </form>
    <p className="auth-alt">Only allow apps you know and trust.</p>
   </section>
  </main>
 </div>;
}
