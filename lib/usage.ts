import {createHash,createHmac,randomBytes,randomUUID,timingSafeEqual} from "node:crypto";
import {isIP} from "node:net";
import {agencyUsageSeparator} from "./agency-key-schema";
import {agencyKeyIdentity,isAgencyKey,type AgencyScope} from "./agency-keys";
import {billingAccount,billingConfig,billingConfigFor,billingKeyIdentity} from "./billing-state";
import {db} from "./database";
import {looksLikeMcpAccessToken,verifyMcpAccessToken} from "./mcp-token";
import {plans} from "./plans";

export const dayMs=86_400_000;
const burstMs=60_000;
const burst={scan:3,draft:5,lookup:4,assistant:8,agent:8,agent_updates:8,catalog:30,share:3,submission:2,feedback:3,checkout:3,auth:3,billing:30} as const;
const visitorCookie="startfund-visitor";
type Action=keyof typeof burst;
type Identity={actor:string;ip:string;plan:keyof typeof plans;cookie?:string;accountId?:string;
 agencyKey?:{id:string;agency:string;scopes:AgencyScope[]}};
type Bucket="daily"|"burst"|"network"|"global";
type Decision={allowed:true}|{allowed:false;bucket:Bucket;retryAfter:number};
const digest=(value:string)=>createHash("sha256").update(value).digest();
export const sameSecret=(a:string,b:string)=>timingSafeEqual(digest(a),digest(b));
const mac=(secret:string,value:string)=>createHmac("sha256",secret).update(value).digest("base64url");
let signingKey:Promise<string>|undefined;
export function usageSecret(){
 if(process.env.RADAR_USAGE_SECRET)return Promise.resolve(process.env.RADAR_USAGE_SECRET);
 return signingKey??=(async()=>{
  const store=await db();
  await store.run("INSERT OR IGNORE INTO usage_settings VALUES ('signing_key',?)",randomBytes(32).toString("hex"));
  const [row]=await store.all("SELECT value FROM usage_settings WHERE key='signing_key'");
  return String(row.value);
 })().catch(e=>{signingKey=undefined;throw e;});
}
const bearer=(request:Request)=>request.headers.get("authorization")?.match(/^Bearer ([^\s]+)$/i)?.[1];
const visitorMatch=(cookies:string|null)=>cookies?.match(/(?:^|;\s*)startfund-visitor=([a-f0-9-]{36})\.([\w-]{43})(?:\.r\.([a-f0-9-]{36}))?(?:;|$)/);
const ownerSignature=(secret:string,id:string)=>mac(secret,"visitor:"+id);
function ownerVisitorId(request:Request,secret:string){
 const value=visitorMatch(request.headers.get("cookie"));
 if(value&&!value[3]&&sameSecret(value[2],ownerSignature(secret,value[1])))return value[1];
}
export async function legacyOwnerVisitor(request:Request){
 return ownerVisitorId(request,await usageSecret());
}
function signedVisitorCookie(request:Request,value:string){
 const secure=new URL(request.url).protocol==="https:"?"; Secure":"";
 return `${visitorCookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000${secure}`;
}
function readVisitor(request:Request,secret:string){
 const owner=ownerVisitorId(request,secret);
 if(owner)return {id:owner};
 const id=randomUUID();
 return {id,cookie:signedVisitorCookie(request,`${id}.${ownerSignature(secret,id)}`)};
}
const trustedProxyHeaders=new Set(["x-forwarded-for","x-vercel-forwarded-for","cf-connecting-ip"]);
function trustedClientIp(request:Request){
 const configured=process.env.RADAR_TRUSTED_IP_HEADER?.trim().toLowerCase();
 const header=process.env.VERCEL==="1"?"x-vercel-forwarded-for":configured&&trustedProxyHeaders.has(configured)?configured:undefined;
 const forwarded=header?request.headers.get(header)?.split(",")[0].trim():undefined;
 return forwarded&&isIP(forwarded)?forwarded:undefined;
}
function networkIdentity(request:Request,secret:string,identity:string){
 const forwarded=trustedClientIp(request);
 return mac(secret,"ip:"+(forwarded??"identity:"+identity));
}
// Hosted MCP calls all arrive from the MCP container's address, so a verified
// account token gets its own burst and network bucket instead of sharing one.
const accountNetwork=(secret:string,id:string)=>mac(secret,"account:"+id);
export async function usageIdentity(request:Request,serviceKey?:string,options:{bearerOnly?:boolean;acceptAgency?:boolean}={}):Promise<Identity|null>{
 const authorization=request.headers.get("authorization");
 const supplied=bearer(request);
 // An Authorization header that is not a valid Bearer token fails closed.
 if(authorization!==null&&!supplied)return null;
 if(options.bearerOnly&&!supplied)return null;
 const billing=billingConfig();
 if(supplied&&isAgencyKey(supplied)){
  const agency=options.acceptAgency&&!serviceKey&&billing?await agencyKeyIdentity(billing.mode,supplied):null;
  if(!agency)return null;
  return {...agency,ip:networkIdentity(request,await usageSecret(),agency.actor)};
 }
 const configured=supplied&&process.env.RADAR_API_KEYS?.split(",").map(key=>key.trim()).some(key=>key.length>=24&&sameSecret(key,supplied));
 const paid=supplied&&!configured&&billing?await billingKeyIdentity(billing.mode,supplied):null;
 // A bearer JWT is an MCP OAuth access token, not an API key. A failed
 // verification falls through to the normal identity paths. Every other
 // unknown bearer value keeps its 401.
 const jwt=supplied&&!configured&&!paid&&looksLikeMcpAccessToken(supplied)?supplied:undefined;
 if(supplied&&!configured&&!paid&&!jwt)return null;
 if(jwt){
  const claims=await verifyMcpAccessToken(request);
  if(claims?.sub){
   const ip=accountNetwork(await usageSecret(),claims.sub);
   const effective=billing&&await billingConfigFor(billing,claims.sub);
   const plan=effective?(await billingAccount(effective.mode,claims.sub))?.plan??"Free":"Free";
   return {actor:"account:"+claims.sub,accountId:claims.sub,ip,plan};
  }
  if(options.bearerOnly)return null;
 }
 const secret=await usageSecret();
 if(paid&&!serviceKey)return {...paid,ip:networkIdentity(request,secret,paid.actor)};
 const key=serviceKey??(jwt?undefined:supplied);
 if(key){
  const actor="key:"+mac(secret,"key:"+key);
  return {actor,ip:networkIdentity(request,secret,actor),plan:"Pro"};
 }
 const hasAccountCookie=request.headers.get("cookie")?.includes("startfund-account.");
 const account=hasAccountCookie?await (await import("./accounts")).readAccount(request.headers):null;
 if(account){
  const effective=billing&&await billingConfigFor(billing,account.id);
  const plan=effective?(await billingAccount(effective.mode,account.id))?.plan??"Free":"Free";
  const actor="account:"+account.id;
  return {actor,accountId:account.id,ip:networkIdentity(request,secret,actor),plan};
 }
 const hadVisitor=Boolean(ownerVisitorId(request,secret));
 const {id,cookie}=readVisitor(request,secret);
 const actor="visitor:"+id;
 return {actor,ip:networkIdentity(request,secret,hadVisitor?"visitor:"+id:"anonymous"),plan:"Free",...(cookie?{cookie}:{})};
}

function globalCap(){
 const n=Number(process.env.RADAR_GLOBAL_DAILY_LIMIT);
 return Number.isSafeInteger(n)&&n>0?n:1000;
}
const firstOfDay=(now:number)=>Math.floor(now/dayMs)*dayMs;
const actionNames={scan:"scans",draft:"drafts",lookup:"company lookups",assistant:"assistant requests",agent:"agent requests",agent_updates:"agent update requests",catalog:"catalog requests",share:"share links",submission:"submissions",feedback:"feedback reports",checkout:"checkout attempts",auth:"login attempts",billing:"billing requests"};
const globalRuns=`coalesce((SELECT runs FROM usage_totals WHERE day=?),0)
 - (SELECT coalesce(sum(runs),0) FROM usage_network WHERE day=? AND action='auth')`;
const recipientRuns="(SELECT coalesce(sum(runs),0) FROM usage_daily WHERE day=? AND actor>=? AND actor<? AND action='auth')";
const recipientDailyLimit=20;
let pruning:{day:number;task:Promise<void>}|undefined;
function pruneUsage(day:number,store:Awaited<ReturnType<typeof db>>){
 if(pruning&&pruning.day>=day)return pruning.task;
 const task=(async()=>{
  // Anonymous visitor metering rows (and other usage meters) are dropped after 90 days.
  const cutoff=day-90*dayMs;
  const [legacy]=await store.all("SELECT name FROM sqlite_schema WHERE type='table' AND name='usage_events'");
  await store.batch([
   ...["usage_daily","usage_network","usage_totals","usage_limit_hits"].map(table=>({sql:`DELETE FROM ${table} WHERE day<?`,args:[cutoff]})),
   {sql:"DELETE FROM usage_bursts WHERE minute<?",args:[day]},
   ...(legacy?[{sql:"DELETE FROM usage_events WHERE at<?",args:[cutoff]}]:[]),
  ]);
 })().catch(e=>{if(pruning?.task===task)pruning=undefined;throw e;});
 pruning={day,task};
 return task;
}
export async function meterUsage(identity:Identity,action:Action,endpoint:string,now=Date.now(),recipient?:string):Promise<Decision>{
 const store=await db();
 const {ip,plan}=identity;
 const actor=action==="catalog"&&identity.cookie?"network:"+ip:identity.actor;
 const day=firstOfDay(now);
 await pruneUsage(day,store);
 const daily=action==="catalog"?0:plans[plan][action];
 const networkLimit=daily*2;
 const minute=Math.floor(now/burstMs)*burstMs;
 const recipientRange=[day,recipient?recipient+".":null,recipient?recipient+"/":null] as const;
 const [entry]=await store.all(`INSERT INTO usage_daily (day,actor,action,endpoint,runs,ip,minute,plan)
 SELECT ?,?,?,?,1,?,?,?
 WHERE coalesce((SELECT runs FROM usage_bursts WHERE minute=? AND ip=? AND action=?),0)<?
   AND (?='catalog' OR (
    (SELECT coalesce(sum(runs),0) FROM usage_daily WHERE day=? AND actor=? AND action=?)<?
    AND coalesce((SELECT runs FROM usage_network WHERE day=? AND ip=? AND action=? AND plan=?),0)<?
    AND (?='auth' OR (${globalRuns})<?)
    AND (? IS NULL OR ${recipientRuns}<?)
   ))
 ON CONFLICT(day,actor,action,endpoint) DO UPDATE
  SET runs=usage_daily.runs+1,ip=excluded.ip,minute=excluded.minute,plan=excluded.plan
 RETURNING runs`,day,actor,action,identity.agencyKey?endpoint+agencyUsageSeparator+identity.agencyKey.id:endpoint,ip,minute,plan,minute,ip,action,burst[action],
 action,day,actor,action,daily,day,ip,action,plan,networkLimit,action,day,day,globalCap(),
 recipient??null,...recipientRange,recipientDailyLimit);
 if(entry)return {allowed:true};
 return deniedUsage(store,identity,action,endpoint,now,recipient);
}

export async function usageToday(actor:string,now=Date.now()):Promise<Partial<Record<Action,number>>>{
 const rows=await (await db()).all("SELECT action,sum(runs) AS runs FROM usage_daily WHERE day=? AND actor=? GROUP BY action",firstOfDay(now),actor);
 return Object.fromEntries(rows.map(row=>[String(row.action),Number(row.runs)]));
}

async function deniedUsage(store:Awaited<ReturnType<typeof db>>,identity:Identity,action:Action,endpoint:string,now:number,recipient?:string):Promise<Decision>{
 const {ip,plan}=identity;
 const actor=action==="catalog"&&identity.cookie?"network:"+ip:identity.actor;
 const day=firstOfDay(now),minute=Math.floor(now/burstMs)*burstMs;
 const daily=action==="catalog"?0:plans[plan][action],networkLimit=daily*2;
 const recipientRange=[day,recipient?recipient+".":null,recipient?recipient+"/":null] as const;
 let bucket:Bucket="burst";
 if(action!=="catalog"){
  const [counts]=await store.all(`SELECT
   (SELECT coalesce(sum(runs),0) FROM usage_daily WHERE day=? AND actor=? AND action=?) AS actor,
   (SELECT runs FROM usage_network WHERE day=? AND ip=? AND action=? AND plan=?) AS network,
   (${globalRuns}) AS global,
   ${recipientRuns} AS recipient`,day,actor,action,day,ip,action,plan,day,day,...recipientRange);
  bucket=Number(counts.actor)>=daily||Number(counts.recipient)>=recipientDailyLimit?"daily":
   action!=="auth"&&Number(counts.global)>=globalCap()?"global":
   Number(counts.network)>=networkLimit?"network":"burst";
 }
 await store.run(`INSERT INTO usage_limit_hits VALUES (?,?,1)
 ON CONFLICT(day,endpoint) DO UPDATE SET hits=hits+1`,day,endpoint);
 return {allowed:false,bucket,retryAfter:Math.max(1,Math.ceil(((bucket==="burst"?minute+burstMs:day+dayMs)-now)/1000))};
}

async function meterDraftWithScan(identity:Identity,endpoint:string,now=Date.now()){
 const store=await db(),{actor,ip,plan}=identity;
 const day=firstOfDay(now),minute=Math.floor(now/burstMs)*burstMs;
 await pruneUsage(day,store);
 const limits=`WITH actions(action,daily,burst) AS (VALUES ('scan',?,?),('draft',?,?)),
 eligible AS MATERIALIZED (
  SELECT action FROM actions
  WHERE coalesce((SELECT runs FROM usage_bursts b WHERE b.minute=? AND b.ip=? AND b.action=actions.action),0)<burst
    AND (SELECT coalesce(sum(runs),0) FROM usage_daily d WHERE d.day=? AND d.actor=? AND d.action=actions.action)<daily
    AND coalesce((SELECT runs FROM usage_network n WHERE n.day=? AND n.ip=? AND n.plan=? AND n.action=actions.action),0)<daily*2
 )`;
 const args=[plans[plan].scan,burst.scan,plans[plan].draft,burst.draft,minute,ip,day,actor,day,ip,plan] as const;
 const rows=await store.all(`${limits},
 chargeable AS MATERIALIZED (
  SELECT action FROM eligible WHERE (SELECT count(*) FROM eligible)=2 AND (${globalRuns})<=?
 )
 INSERT INTO usage_daily (day,actor,action,endpoint,runs,ip,minute,plan)
 SELECT ?,?,action,?,1,?,?,? FROM chargeable WHERE true
 ON CONFLICT(day,actor,action,endpoint) DO UPDATE
 SET runs=usage_daily.runs+1,ip=excluded.ip,minute=excluded.minute,plan=excluded.plan
 RETURNING action`,...args,day,day,globalCap()-2,day,actor,endpoint,ip,minute,plan);
 if(rows.length)return;
 const available=await store.all(`${limits} SELECT action FROM eligible`,...args);
 const action=available.some(row=>row.action==="scan")&&!available.some(row=>row.action==="draft")?"draft":"scan";
 const decision=available.length===2
  ?{allowed:false as const,bucket:"global" as const,retryAfter:Math.ceil((day+dayMs-now)/1000)}
  :await deniedUsage(store,identity,action,endpoint,now);
 return !decision.allowed?usageError(action,plan,decision):undefined;
}

export function usageError(action:Action,plan:keyof typeof plans,decision:Extract<Decision,{allowed:false}>){
 const {bucket,retryAfter}=decision;
 const wait=bucket==="burst"?`${retryAfter} s`:`${Math.ceil(retryAfter/3600)} h`;
 const error=bucket==="daily"?`You’ve used today’s ${plan==="Free"?"free ":""}${actionNames[action]} — try again in ${wait}.`:
  bucket==="burst"?`Too many requests at once — try again in ${wait}.`:`Startfund has reached a shared usage limit — try again in ${wait}.`;
 return Response.json({error,pricing:plan==="Free"?"/pricing":undefined},{
  status:429,headers:{"Retry-After":String(retryAfter),"Cache-Control":"no-store"},
 });
}

export async function withUsage(request:Request,action:Action|"deferred-draft",endpoint:string,handler:(identity:Identity,charge:(action:Action|"draft-with-scan")=>Promise<Response|undefined>)=>Promise<Response>,
 options:{proOnly?:boolean;accountOnly?:boolean;bearerOnly?:boolean;scope?:AgencyScope;recover?:(identity:Identity)=>Promise<Response|undefined>}={}){
 const identity=await usageIdentity(request,undefined,{bearerOnly:options.bearerOnly,acceptAgency:true});
 if(!identity)return Response.json({error:"Invalid API key."},{status:401});
 if(identity.agencyKey&&(!options.scope||!identity.agencyKey.scopes.includes(options.scope)))
  return Response.json({error:"API key does not grant the required scope."},{status:403});
 if(options.accountOnly&&!identity.accountId)return Response.json({error:"Sign in to continue."},{status:401});
 if(options.proOnly&&identity.plan==="Free")return Response.json({error:"Pro or Premium API access required."},{status:403});
 const label=request.headers.get("x-startfund-client")==="mcp"?"mcp:"+endpoint:endpoint;
 let response=await options.recover?.(identity);
 if(!response){
  const charge=async (action:Action|"draft-with-scan")=>{
   if(action==="draft-with-scan")return meterDraftWithScan(identity,label);
   const decision=await meterUsage(identity,action,label);
   if(!decision.allowed)return usageError(action,identity.plan,decision);
  };
  response=(action==="deferred-draft"?undefined:await charge(action))??await handler(identity,charge);
 }
 if(label.startsWith("mcp:")&&response.ok){
  const {trackActivationOnce}=await import("./analytics");
  void trackActivationOnce("activation_mcp",identity.actor,label);
 }
 if(identity.cookie)response.headers.append("Set-Cookie",identity.cookie);
 return response;
}

export async function withAccountLinkUsage(request:Request,email:string,handler:()=>Promise<Response>){
 const secret=await usageSecret();
 const recipient="email-network:"+mac(secret,"email:"+email.toLowerCase());
 const ip=networkIdentity(request,secret,recipient);
 const identity:Identity={actor:recipient+"."+ip,ip,plan:"Free"};
 const decision=await meterUsage(identity,"auth","auth:link",Date.now(),recipient);
 return decision.allowed?handler():usageError("auth",identity.plan,decision);
}

const magicLinkVerifyBurst=10;
export async function withMagicLinkVerifyLimit(request:Request,handler:()=>Promise<Response>){
 if(!trustedClientIp(request))return handler();
 const store=await db();
 const now=Date.now(),day=firstOfDay(now),minute=Math.floor(now/burstMs)*burstMs;
 const ip=networkIdentity(request,await usageSecret(),"");
 await pruneUsage(day,store);
 const [entry]=await store.all(`INSERT INTO usage_bursts (minute,ip,action,runs) VALUES (?,?,?,1)
 ON CONFLICT(minute,ip,action) DO UPDATE SET runs=usage_bursts.runs+1
 WHERE usage_bursts.runs<?
 RETURNING runs`,minute,ip,"magic_link_verify",magicLinkVerifyBurst);
 if(entry)return handler();
 await store.run(`INSERT INTO usage_limit_hits VALUES (?,?,1)
 ON CONFLICT(day,endpoint) DO UPDATE SET hits=hits+1`,day,"auth:magic-link");
 const retryAfter=Math.max(1,Math.ceil((minute+burstMs-now)/1000));
 return Response.json({error:`Too many sign-in link attempts — try again in ${retryAfter} s.`},{
  status:429,headers:{"Retry-After":String(retryAfter),"Cache-Control":"no-store"},
 });
}

export async function usageReport(now=Date.now()){
 const store=await db(), from=firstOfDay(now)-6*dayMs;
 const [days,endpoints,hits]=await Promise.all([
  store.all("SELECT day,sum(runs) AS runs FROM usage_daily WHERE day>=? GROUP BY day ORDER BY day DESC",from),
  store.all(`SELECT CASE WHEN instr(endpoint,?)>0 THEN substr(endpoint,1,instr(endpoint,?)-1) ELSE endpoint END AS endpoint,
   sum(runs) AS runs FROM usage_daily WHERE day>=? GROUP BY 1 ORDER BY runs DESC,1`,agencyUsageSeparator,agencyUsageSeparator,from),
  store.all("SELECT endpoint,sum(hits) AS hits FROM usage_limit_hits WHERE day>=? GROUP BY endpoint ORDER BY hits DESC,endpoint",from),
 ]);
 return {days,endpoints,hits};
}
