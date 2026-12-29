import {verifyOAuthQueryParams} from "@better-auth/oauth-provider";
import Link from "next/link";
import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {accountAuth,readAccount} from "../../lib/accounts";
import {
 consentTrust,redirectHost,sanitizeConsentClientName,
} from "../../lib/oauth-client-policy";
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
 const callback=signed.get("redirect_uri");
 const scopes=(signed.get("scope")??"").split(" ").filter(Boolean);
 const host=redirectHost(callback);
 const trust=consentTrust(clientId);
 let suppliedName:string|null=null;
 try{
  const client=await auth.api.getOAuthClientPublic({query:{client_id:clientId},headers:requestHeaders});
  suppliedName=client.client_name||null;
 }catch{}
 const clientName=sanitizeConsentClientName(suppliedName,clientId);
 return <div className="auth-shell">
  <header className="auth-nav"><Link href="/" className="brand"><BrandMark size={30}/> Startfund</Link><Link className="auth-access" href="/app">Back to Startfund</Link></header>
  <main className="auth-main">
   <section className="auth-intro">
    <p className="eyebrow"><span className="live"/> AUTHORIZE</p>
    <h1>Allow this app to act for you?</h1>
    <p>A third-party app wants to connect to your Startfund account. Check the redirect destination before you decide.</p>
   </section>
   <section className="auth-card" aria-labelledby="consent-title">
    <div className="auth-card-head">
     <p className="eyebrow">{trust.verified?"CLIENT METADATA":"UNVERIFIED APP"}</p>
     <h2 id="consent-title">{clientName}</h2>
     {!trust.verified&&<p role="status"><strong>Unverified app.</strong> This client was not published as a client metadata document. Anyone can register a name like this when dynamic registration is enabled. Only continue if you trust where it will send you.</p>}
     {trust.verified&&<p>{trust.label}{redirectHost(clientId)?<> ({redirectHost(clientId)}).</>:'.'}</p>}
     <p>{host?<>After you allow access, you will be sent to <b>{host}</b>.</>:"No redirect target was provided."}</p>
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
    <p className="auth-alt">Only allow apps you started connecting yourself, and only if the redirect host looks right.</p>
   </section>
  </main>
 </div>;
}
