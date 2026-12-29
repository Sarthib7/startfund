import {createHash,createHmac,randomBytes,timingSafeEqual} from "node:crypto";
import type {SQLInputValue} from "node:sqlite";
import {LibsqlDialect} from "@libsql/kysely-libsql";
import {cimd} from "@better-auth/cimd";
import {fetchClientMetadataResource} from "@better-auth/cimd/node";
import {mcp} from "@better-auth/mcp";
import {betterAuth} from "better-auth";
import {getSessionCookie} from "better-auth/cookies";
import {jwt,magicLink} from "better-auth/plugins";
import {Kysely,SqliteDialect} from "kysely";
import {inviteCodeHash} from "./beta-auth";
import {escapeHtml,emailTemplate} from "./email-template";
import {DEFAULT_MCP_RESOURCE,mcpPluginOptions,uniformClientMetadataFetch} from "./mcp-oauth-options";
import {productHeader} from "./product-keys";
import {chosenProduct,listProducts,productRowId} from "./products";
import {joinWaitlist} from "./waitlist";
import {db} from "./database";
import {alertNewUser} from "./telegram";

const cookiePrefix="startfund-account";
const linkSeconds=600;
const digest=(value:string)=>createHash("sha256").update(value).digest("hex");
const testTransport=()=>process.env.NODE_ENV==="test"||Boolean(process.env.NODE_TEST_CONTEXT);
const capturedLinks=new Map<string,string>();
const localSecret=randomBytes(32).toString("hex");
export const registrationMode=()=>process.env.REGISTRATION_MODE==="open"?"open":"invite";
export const mcpResource=()=>process.env.MCP_RESOURCE_URL||DEFAULT_MCP_RESOURCE;

export function accountCallback(value:unknown){
 if(typeof value!=="string"||!value.startsWith("/")||value.startsWith("//")||value.includes("\\"))return "/app";
 const url=new URL(value,"https://startfund.invalid");
 return url.origin==="https://startfund.invalid"&&!url.pathname.startsWith("//")&&!url.pathname.startsWith("/\\")?url.pathname+url.search:"/app";
}

// The OAuth provider redirects an unauthenticated caller to the login page with
// the signed authorization query attached and no `next`, so the browser lands on
// /app after sign-in instead of finishing the authorization. Rebuild that path
// here so the login page can pass it through the magic-link flow.
export function oauthAuthorizePath(params:Record<string,string|string[]|undefined>){
 const first=(key:string)=>{
  const value=params[key];
  return (Array.isArray(value)?value[0]:value)??undefined;
 };
 if(!first("client_id")||!first("sig"))return undefined;
 const query=new URLSearchParams();
 for(const [key,value] of Object.entries(params)){
  if(key==="next"||key==="error")continue;
  for(const item of Array.isArray(value)?value:[value]) if(typeof item==="string") query.append(key,item);
 }
 return `/api/auth/oauth2/authorize?${query.toString()}`;
}

export function takeCapturedAccountLink(email:string){
 const link=capturedLinks.get(email);
 capturedLinks.delete(email);
 return link;
}

// The canonical public site origin, for anything (not only account sign-in
// links) that needs an absolute https URL, such as a beta approval email.
export function accountBaseURL(){
 const host=process.env.VERCEL_PROJECT_PRODUCTION_URL??process.env.VERCEL_URL;
 return process.env.BETTER_AUTH_URL||process.env.RADAR_PUBLIC_ORIGIN||(host?`https://${host}`:"http://localhost:3100");
}

function accountOrigins(){
 const aliases=(process.env.RADAR_ACCOUNT_ORIGINS??"").split(",").flatMap(value=>{
  const origin=value.trim().replace(/\/$/,"");
  const url=URL.parse(origin);
  return url?.protocol==="https:"&&url.origin===origin?[origin]:[];
 });
 return [new URL(accountBaseURL()).origin,...aliases,...(process.env.VERCEL==="1"?
  [process.env.VERCEL_URL,process.env.VERCEL_BRANCH_URL,process.env.VERCEL_PROJECT_PRODUCTION_URL]
   .filter(Boolean).map(host=>`https://${host}`):[])];
}

export function validAccountOrigin(request:Request,{requireOrigin=false}={}){
 const origin=request.headers.get("origin");
 if(request.headers.get("sec-fetch-site")==="cross-site")return false;
 if(!origin)return !requireOrigin;
 const origins=accountOrigins();
 const forwarded=request.headers.get("x-forwarded-host");
 const forwardedOrigin=process.env.VERCEL==="1"&&forwarded?`https://${forwarded}`:null;
 const requestOrigin=new URL(request.url).origin;
 const publicOrigin=forwardedOrigin&&origins.includes(forwardedOrigin)?forwardedOrigin:
  process.env.VERCEL==="1"&&!origins.includes(requestOrigin)?origins[0]:requestOrigin;
 return origin===publicOrigin||(!forwardedOrigin&&publicOrigin===requestOrigin&&!origins.includes(requestOrigin)&&origin===origins[0]);
}

function authSecret(){
 return process.env.BETTER_AUTH_SECRET||(process.env.NODE_ENV!=="production"||testTransport()?localSecret:null);
}

function authConfig(){
 const secret=authSecret();
 return secret?{url:accountBaseURL(),secret}:null;
}

function mailConfig(){
 const key=process.env.RESEND_API_KEY,from=process.env.RADAR_EMAIL_FROM;
 return key&&from?{key,from}:null;
}

// linkSeconds is always a whole number of minutes today (600s = 10 minutes);
// round rather than assume, so a future change to seconds still reads right.
function minutesText(seconds:number){
 const minutes=Math.max(1,Math.round(seconds/60));
 return `${minutes} minute${minutes===1?"":"s"}`;
}

export const signInSubject="Your Startfund sign-in link";
export function signInMail(url:string){
 // better-auth's magic-link plugin consumes the token atomically on first
 // verification (allowedAttempts is intentionally ignored), so it always
 // works once — see node_modules/better-auth/dist/plugins/magic-link.
 return emailTemplate({
  origin:accountBaseURL(),
  preheader:"Your one-time Startfund sign-in link.",
  title:"Here\u2019s your sign-in link",
  paragraphs:[`This link works for ${minutesText(linkSeconds)}. It works once.`],
  button:{label:"Sign in to Startfund",url},
  note:"If you didn\u2019t ask for this, you can ignore this email.",
  footer:`Or copy this link: <a style="color:inherit" href="${escapeHtml(url)}">${escapeHtml(url)}</a>`,
 });
}

async function sendAccountLink(email:string,url:string){
 if(testTransport()){capturedLinks.set(email,url);return;}
 if(process.env.NODE_ENV==="development"){console.info(`[account login link] ${url}`);return;}
 const mail=mailConfig();
 if(!mail)throw new Error("Account email delivery is unavailable.");
 const {html,text}=signInMail(url);
 const response=await fetch("https://api.resend.com/emails",{
  method:"POST",signal:AbortSignal.timeout(8000),
  headers:{authorization:`Bearer ${mail.key}`,"content-type":"application/json"},
  body:JSON.stringify({from:mail.from,to:[email],subject:signInSubject,html,text}),
 });
 if(!response.ok)throw new Error(`Account email delivery failed (HTTP ${response.status}).`);
}

async function initAuth(config:NonNullable<ReturnType<typeof authConfig>>){
 const store=await db();
 const dialect=store.remote?new LibsqlDialect({
  url:process.env.TURSO_DATABASE_URL!,authToken:process.env.TURSO_AUTH_TOKEN!,
  fetch:(input:RequestInfo|URL,init?:RequestInit)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)}),
 }):new SqliteDialect({
  database:{
   close:()=>{},
   prepare(sql){
    const statement=store.connection.prepare(sql);
    return {
     reader:statement.columns().length>0,
     all:args=>statement.all(...args as SQLInputValue[]),
     run:args=>statement.run(...args as SQLInputValue[]),
     iterate:args=>statement.iterate(...args as SQLInputValue[]),
    };
   },
  },
 });
 return betterAuth({
  baseURL:config.url,
  trustedOrigins:accountOrigins(),
  secret:config.secret,
  database:{db:new Kysely({dialect}),type:"sqlite"},
  advanced:{
   cookiePrefix,
   ...(process.env.VERCEL==="1"?{ipAddress:{ipAddressHeaders:["x-vercel-forwarded-for"]}}:{}),
  },
  // Rate limiting uses memory storage: zero schema risk, and Vercel warm
  // instances still absorb the common script-hammering pattern. Distributed
  // abuse across cold instances is the documented residual; the database-backed
  // upgrade is a follow-up that needs a rate_limit table migration.
  rateLimit:{
   enabled:true,
   window:60,max:100,
   customRules:{
    "/sign-in/magic-link":{window:600,max:5},
    "/magic-link/verify":{window:60,max:10},
    // pen-test #137 — throttles the unauth CIMD client_id probe path (uniformClientMetadataFetch collapses errors; this caps probe volume per IP).
    "/oauth2/authorize":{window:600,max:10},
   },
  },
  disabledPaths:["/token","/sign-in/magic-link"],
  user:{modelName:"auth_user",additionalFields:{registrationKey:{type:"string",required:false,input:false,returned:false}}},
  session:{modelName:"auth_session"},
  account:{modelName:"auth_account"},
  verification:{modelName:"auth_verification"},
  databaseHooks:{user:{create:{
   async before(user,ctx){
    const token=ctx?.path==="/magic-link/verify"?ctx.query?.token:null;
    if(typeof token!=="string")return false;
    const registrationKey=digest(token);
    const [registration]=await store.all(`SELECT 1 FROM account_registrations r LEFT JOIN beta_invites i ON i.code_hash=r.invite_hash
     WHERE r.token_hash=? AND r.email=? AND r.expires>?
      AND (r.invite_hash IS NULL OR (i.used IS NULL AND i.expires>?))`,registrationKey,user.email,Date.now(),Date.now());
    return registration?{data:{...user,registrationKey}}:false;
   },
   async after(user){
    const {analyticsDistinctId,trackSafe}=await import("./analytics");
    trackSafe("signup",analyticsDistinctId(user.id),{source:"magic_link"});
    await alertNewUser({id:user.id,email:user.email}).catch(()=>{});
   },
  }}},
  plugins:[magicLink({
   expiresIn:linkSeconds,storeToken:"hashed",
   async sendMagicLink({email,url,token,metadata}){
    if(metadata?.register===true){
     const expires=Date.now()+linkSeconds*1000;
     await store.batch([
      {sql:"DELETE FROM account_registrations WHERE expires<=?",args:[Date.now()]},
      {sql:"INSERT INTO account_registrations VALUES (?,?,?,?,?)",
       args:[digest(token),email,typeof metadata.inviteHash==="string"?metadata.inviteHash:null,
        typeof metadata.credits==="number"?metadata.credits:0,expires]},
     ]);
    }
    await sendAccountLink(email,url);
   },
  }),
  // OAuth 2.1 authorization server for the MCP endpoint. The resource server
  // (mcp-server/) accepts only RS256/ES256, so pin ES256 for the signing key.
  jwt({disableSettingJwtHeader:true,jwks:{keyPairConfig:{alg:"ES256"}}}),
  mcp(mcpPluginOptions(process.env)),
  cimd({fetchClientMetadataResource:uniformClientMetadataFetch(fetchClientMetadataResource),metadataProfile:"mcp-2026-07-28"}),
 ],
});
}

let auth:ReturnType<typeof initAuth>|undefined;
export function accountAuth(){
 const config=authConfig();
 if(!config)return null;
 return auth??=initAuth(config).catch(error=>{auth=undefined;throw error;});
}

export async function readAccount(headers:Headers){
 if(!getSessionCookie(headers,{cookiePrefix}))return null;
 const instance=await accountAuth();
 return (await instance?.api.getSession({headers,query:{disableRefresh:true}}))?.user??null;
}

export const profileCookie="startfund-profile";
export const clearProfileCookie=`${profileCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
const profileUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const profileMac=(secret:string,id:string)=>createHmac("sha256",secret).update("profile:"+id).digest("base64url");
const sameMac=(actual:string,expected:string)=>timingSafeEqual(
 createHash("sha256").update(actual).digest(),createHash("sha256").update(expected).digest());

export function signedProfileId(id:string){
 if(!profileUuid.test(id))return undefined;
 const secret=authSecret();
 return secret?`${id}.${profileMac(secret,id)}`:undefined;
}

function signedProfileFromCookie(headers:Headers){
 const value=headers.get("cookie")?.match(/(?:^|;\s*)startfund-profile=([^;]*)(?:;|$)/)?.[1];
 const secret=authSecret();
 if(!value||!secret)return undefined;
 const parts=value.split(".");
 if(parts.length!==2)return undefined;
 const [id,mac]=parts;
 if(!profileUuid.test(id)||!mac)return undefined;
 return sameMac(mac,profileMac(secret,id))?id:undefined;
}

// The product a request is about: the one its page names, else the remembered one, else the account's first.
export async function radarProfileId(headers:Headers,accountId?:string){
 if(!accountId)return signedProfileFromCookie(headers);
 return productRowId(accountId,headers.get(productHeader))??chosenProduct(await listProducts(accountId),headers)?.id??`account:${accountId}`;
}

export async function readRadarProfileId(headers:Headers){
 const account=await readAccount(headers);
 return radarProfileId(headers,account?.id);
}

export async function issueAccountLink(input:{email:string;code?:string;next?:string},headers:Headers){
 if(!testTransport()&&process.env.NODE_ENV!=="development"&&!mailConfig())return "unavailable";
 const instance=await accountAuth();
 if(!instance)return "unavailable";
 const email=input.email.toLowerCase();
 const store=await db();
 const [account]=await store.all("SELECT id FROM auth_user WHERE email=?",email);
 let metadata:Record<string,unknown>|undefined;
 if(!account){
  const inviteHash=input.code?inviteCodeHash(input.code):null;
  // The sign-in page tells a new member they are on the list, so record them.
  // Both early returns below mean "no account will be created for this attempt".
  if(!input.code&&registrationMode()==="invite"){
   await joinWaitlist({email,applyForBeta:true}).catch(()=>{});
   return "accepted";
  }
  if(input.code&&(!inviteHash||!(await store.all("SELECT id FROM beta_invites WHERE code_hash=? AND used IS NULL AND expires>?",inviteHash,Date.now())).length)){
   await joinWaitlist({email,applyForBeta:true}).catch(()=>{});
   return "accepted";
  }
  const value=Number(process.env.STARTER_CREDITS??10);
  const credits=Number.isSafeInteger(value)&&value>=0?value:10;
  metadata={register:true,inviteHash,credits};
 }
 try{
  await instance.api.signInMagicLink({headers,body:{email,callbackURL:accountCallback(input.next),errorCallbackURL:"/login",metadata}});
 }catch(error){
  console.warn("Account sign-in link could not be issued.");
  const {captureException}=await import("./monitoring");
  captureException(error,{tags:{area:"magic_link"}});
 }
 return "accepted";
}
