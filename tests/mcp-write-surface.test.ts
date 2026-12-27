import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import test from "node:test";
import { POST as assistant } from "../app/api/assistant/route";
import { POST as digestPost } from "../app/api/digest/route";
import { issueAccountLink, mcpResource, readAccount, takeCapturedAccountLink, accountAuth } from "../lib/accounts";
import { POST as verifyLink } from "../app/api/auth/magic-link/verify/route";
import { recordBillingEvent, rememberBillingCustomer } from "../lib/billing-state";
import { db } from "../lib/database";
import { plans } from "../lib/plans";
import { getShare } from "../lib/shares";
import { dayMs, usageIdentity } from "../lib/usage";
import { publicSpecs, respond } from "../scripts/mcp-protocol.mjs";

const origin="https://startfund.example";
Object.assign(process.env,{RADAR_DB_PATH:":memory:",BETTER_AUTH_URL:origin,
 BETTER_AUTH_SECRET:"test-only-write-surface-secret-32bytes",REGISTRATION_MODE:"open",
 STRIPE_SECRET_KEY:"sk_test_mock",STRIPE_WEBHOOK_SECRET:"whsec_mock",STRIPE_PRICE_ID:"price_pro",
 MCP_RESOURCE_URL:"https://mcp.example.test/mcp"});

const profile={name:"Example",description:"Software for industrial energy efficiency",sector:"Climate software",
 stage:"Pre-seed",needs:["Grant"],companyCountry:"GB"};
const request=(path:string,{key,cookie,body,originHeader}:{
 key?:string;cookie?:string;body?:unknown;originHeader?:string
}={})=>new Request(origin+path,{method:"POST",headers:{
 ...(key?{authorization:"Bearer "+key}:{}),...(cookie?{cookie}:{}),
 ...(body!==undefined?{"content-type":"application/json",...(originHeader?{origin:originHeader}:{})}:{}),
 },...(body!==undefined?{body:JSON.stringify(body)}:{})});

test("write tool dispatch shapes the upstream path and body",async()=>{
 const calls:Array<{href:string;body:unknown}>=[];
 const config={url:"https://startfund.test",
  fetchImpl:async(url:URL,init:{body?:string})=>{
   calls.push({href:url.href,body:init.body?JSON.parse(init.body):undefined});
   return new Response(JSON.stringify({ok:true}),{status:200,headers:{"content-type":"application/json"}});
  }};
 const call=(id:number,name:string,args:object)=>respond({jsonrpc:"2.0",id,method:"tools/call",params:{name,arguments:args}},config);
 await call(1,"suggest_opportunity",{type:"Grant",name:"Acme fund",url:"https://example.com/fund",region:"EU",deadline:"",amount:null,currency:"EUR",description:"Grants for energy software."});
 await call(2,"update_delivery_preferences",{weeklyDigest:true,alertFrequency:"weekly",topics:["energy"],regions:["EU"]});
 await call(3,"draft_outreach",{profile,id:"listing-1"});
 const requestId=randomUUID();
 await call(4,"share_report",{profile,requestId});
 assert.equal(calls[0].href,"https://startfund.test/api/suggestions");
 assert.deepEqual(calls[0].body,{type:"Grant",name:"Acme fund",url:"https://example.com/fund",region:"EU",deadline:"",amount:null,currency:"EUR",description:"Grants for energy software."});
 assert.equal(calls[1].href,"https://startfund.test/api/digest");
 assert.deepEqual(calls[1].body,{action:"preferences",preferences:{weeklyDigest:true,alertFrequency:"weekly",topics:["energy"],regions:["EU"]}});
 assert.equal(calls[2].href,"https://startfund.test/api/assistant");
 assert.equal((calls[2].body as {action:string}).action,"draft_outreach");
 assert.equal((calls[2].body as {id:string}).id,"listing-1");
 assert.equal(calls[3].href,"https://startfund.test/api/assistant");
 assert.deepEqual(calls[3].body,{action:"share_report",profile,requestId});
});

test("the four write tools are public specs with object schemas",()=>{
 for(const name of ["draft_outreach","share_report","suggest_opportunity","update_delivery_preferences"]){
  const spec=publicSpecs.find(tool=>tool.name===name);
  assert.ok(spec,`${name} must be a public tool`);
  assert.equal(spec.inputSchema.type,"object");
 }
 const shareSchema=publicSpecs.find(tool=>tool.name==="share_report")?.inputSchema;
 assert.ok(shareSchema&&"required" in shareSchema);
 assert.deepEqual(shareSchema.required,["profile"]);
});

test("assistant draft_outreach and share_report run offline against fixture catalog rows",async t=>{
 const offline=t.mock.method(globalThis,"fetch",()=>{throw new Error("Offline test");});
 let frozen=Date.parse("2026-03-04T11:33:45Z");
 t.mock.method(Date,"now",()=>frozen);
 const store=await db();
 const fetchedAt=new Date().toISOString();
 const listing={id:"fixture-grant",title:"Industrial energy efficiency grant",kind:"Grant",
  region:"UK",source:"UK Find a Grant",url:"https://example.com/grant",deadline:"2030-01-01",amount:10000,currency:"GBP",
  eligibility:"UK companies",status:"Open",fetchedAt};
 await store.run("INSERT INTO sources VALUES (?,?,?)",listing.source,fetchedAt,JSON.stringify([listing]));
 await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",listing.id,listing.source,null,JSON.stringify(listing));

 const visitor=await usageIdentity(request("/api/assistant"));
 assert.ok(visitor?.cookie);
 const cookie=visitor.cookie.split(";")[0];
 const sendDraft=(id:string,draftProfile=profile)=>assistant(request("/api/assistant",{cookie,body:{action:"draft_outreach",profile:draftProfile,id}}));
 const draft=await sendDraft("fixture-grant");
 assert.equal(draft.status,200);
 const draftBody=await draft.json();
 assert.match(draftBody.mode,/Template/);
 assert.ok(draftBody.subject.length>0&&draftBody.body.length>0&&draftBody.why.length>0);
 const scans=()=>store.all("SELECT runs FROM usage_daily WHERE actor=? AND action='scan' AND endpoint='assistant:draft_outreach'",visitor.actor);
 assert.deepEqual((await scans()).map(row=>row.runs),[1],"the cache miss charges one scan");
 await store.run("INSERT INTO usage_daily VALUES (?,?, 'scan', 'fixture:quota', ?,?,?,?)",
  Math.floor(frozen/dayMs)*dayMs,visitor.actor,plans.Free.scan-1,visitor.ip,Math.floor(frozen/60_000)*60_000,visitor.plan);
 assert.equal((await sendDraft("missing")).status,404,"the cached scan can be read at the scan limit");
 const fetches=offline.mock.callCount();
 const blocked=await sendDraft("fixture-grant",{...profile,description:"Uncached industrial battery management software"});
 assert.equal(blocked.status,429);
 assert.match((await blocked.json()).error,/free scans/i);
 assert.equal(offline.mock.callCount(),fetches,"the denied scan did not fetch anything");
 assert.deepEqual((await scans()).map(row=>row.runs),[1],"neither the cache hit nor the denied scan charges scan quota");
 const drafts=()=>store.all("SELECT runs FROM usage_daily WHERE actor=? AND action='draft' AND endpoint='assistant:draft_outreach'",visitor.actor);
 assert.deepEqual((await drafts()).map(row=>row.runs),[2],"the denied scan does not burn a draft");

 frozen+=60_000;
 const requestId=randomUUID();
 const call={jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"share_report",arguments:{profile,requestId}}};
 let lostPath:string|undefined;
 const visitorCookieRef:{value?:string}={};
 const config={url:origin,visitorCookieRef,fetchImpl:async(url:URL,init:RequestInit)=>{
  const share=await assistant(new Request(url,init));
  if(lostPath)return share;
  assert.equal(share.status,201);
  lostPath=(await share.json()).path;
  throw new Error("response lost after publication");
 }};
 const first=await respond(call,config);
 assert.equal(first.result.isError,true);
 assert.equal(config.visitorCookieRef.value,undefined);
 const retry=await respond({...call,id:2},config);
 assert.equal(retry.result.isError,undefined);
 const {path,url}=JSON.parse(retry.result.content[0].text);
 assert.equal(url,origin+path,"the reply holds a link that can be shared as it is");
 assert.ok(lostPath);
 assert.equal(path,lostPath);
 assert.match(path,/^\/s\/[\w-]{32}$/);
 const snapshot=await getShare(path.slice(3));
 assert.ok(snapshot);
 assert.equal(snapshot.company.name,profile.name);
 assert.equal(JSON.stringify(snapshot).includes("email"),false);

 const [{total}]=await store.all("SELECT count(*) AS total FROM shared_scans");
 assert.equal(total,1);
 const usage=await store.all("SELECT action,endpoint,runs FROM usage_daily WHERE endpoint LIKE '%assistant:%'");
 assert.ok(usage.some(row=>row.action==="draft"&&row.endpoint==="assistant:draft_outreach"),"draft metering");
 assert.deepEqual(usage.filter(row=>row.action==="scan"&&row.endpoint==="mcp:assistant:share_report").map(row=>row.runs),[1]);

 const legacyCall={...call,params:{name:"share_report",arguments:{profile}}};
 lostPath=undefined;
 const legacyVisitor=await usageIdentity(request("/api/assistant"));
 assert.ok(legacyVisitor?.cookie);
 const legacyCookie=legacyVisitor.cookie.split(";")[0];
 config.visitorCookieRef.value=legacyCookie;
 assert.equal((await respond(legacyCall,config)).result.isError,true);
 const legacyPath=lostPath;
 assert.ok(legacyPath);
 assert.notEqual(legacyPath,path,"the explicit ID creates a distinct share");
 frozen+=30_000;
 const legacyRetry={...legacyCall,params:{name:"share_report",arguments:{profile}}};
 const legacyResult=await respond(legacyRetry,config);
 assert.equal(legacyResult.result.isError,undefined);
 assert.equal(JSON.parse(legacyResult.result.content[0].text).path,legacyPath,"a retry can cross the window boundary");
 const [recoveredUsage]=await store.all("SELECT sum(runs) AS total FROM usage_daily WHERE endpoint='mcp:assistant:share_report'");
 assert.equal(recoveredUsage.total,2,"recovering either share did not charge again");
 const sendLegacy=(cookie?:string)=>assistant(request("/api/assistant",{cookie,body:{action:"share_report",profile}}));
 const stranger=await sendLegacy();
 assert.equal(stranger.status,201);
 const strangerPath=(await stranger.json()).path;
 assert.notEqual(strangerPath,legacyPath,"a request without a visitor cookie cannot recover a link");
 const strangerCookie=stranger.headers.get("set-cookie")?.split(";")[0];
 assert.ok(strangerCookie);
 const strangerRetry=await sendLegacy(strangerCookie);
 assert.equal(strangerRetry.status,201);
 assert.notEqual((await strangerRetry.json()).path,legacyPath,"another visitor on the same network cannot recover the link");
 frozen+=5*60_000;
 const expiredResult=await respond(legacyCall,config);
 assert.equal(expiredResult.result.isError,undefined);
 assert.notEqual(JSON.parse(expiredResult.result.content[0].text).path,legacyPath,"the implicit retry window expires");
 assert.equal(JSON.parse((await respond(call,config)).result.content[0].text).path,path,"explicit IDs still recover after the window");
});

async function session(email:string,premium:boolean){
 assert.equal(await issueAccountLink({email},new Headers()),"accepted");
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verifyLink(new Request(origin+"/api/auth/magic-link/verify",{
  method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!}),
 }));
 const cookie=response.headers.getSetCookie().find(x=>x.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(new Headers({cookie}));
 assert.ok(user);
 if(premium){
  await rememberBillingCustomer("test",user.id,"cus_"+email);
  await recordBillingEvent("test","evt_"+email,1,"cus_"+email,"sub_"+email,"active","Premium");
 }
 return {id:user.id,cookie};
}

test("changing plan preserves an account's share links without changing snapshot visibility",async t=>{
 t.mock.method(globalThis,"fetch",()=>{throw new Error("Offline test");});
 const email="changing-plan@example.test";
 const user=await session(email,false);
 const send=(requestId?:string)=>assistant(request("/api/assistant",{cookie:user.cookie,body:{action:"share_report",profile,requestId}}));
 const store=await db();
 const requestId=randomUUID();
 const original=await send(requestId);
 assert.equal(original.status,201);
 const {path}=await original.json();
 const snapshot=await getShare(path.slice(3));
 assert.ok(snapshot);
 const implicit=await send();
 assert.equal(implicit.status,201);
 const implicitPath=(await implicit.json()).path;
 assert.notEqual(implicitPath,path);
 assert.equal((await usageIdentity(request("/api/assistant",{cookie:user.cookie})))?.plan,"Free");
 await rememberBillingCustomer("test",user.id,"cus_"+email);
 await recordBillingEvent("test","evt_"+email,1,"cus_"+email,"sub_"+email,"active","Premium");
 assert.equal((await usageIdentity(request("/api/assistant",{cookie:user.cookie})))?.plan,"Premium");
 const retry=await send(requestId);
 assert.equal(retry.status,200);
 assert.equal((await retry.json()).path,path);
 const implicitRetry=await send();
 assert.equal(implicitRetry.status,200);
 assert.equal((await implicitRetry.json()).path,implicitPath);
 assert.deepEqual(await getShare(path.slice(3)),snapshot);
 const [usage]=await store.all("SELECT sum(runs) AS total FROM usage_daily WHERE actor=? AND endpoint='assistant:share_report'","account:"+user.id);
 assert.equal(usage.total,2);
});

test("delivery preferences accept a Premium OAuth bearer and reject other credentials",async()=>{
 const instance=await accountAuth();
 assert.ok(instance);
 const baseURL=(await instance.$context).baseURL;
 const resource=mcpResource();
 const sign=async(sub:string)=>{
  const signed=await instance.api.signJWT({body:{payload:{iss:baseURL,aud:resource,sub}}});
  return (signed as {token:string}).token;
 };
 const premium=(await session("write-premium@example.com",true)).id;
 const free=(await session("write-free@example.com",false)).id;
 const settings={weeklyDigest:true,alertFrequency:"weekly" as const,topics:["energy"],regions:["EU" as const]};
 const token=await sign(premium);
 const write=(key:string)=>digestPost(request("/api/digest",{key,body:{action:"preferences",preferences:settings}}));

 const ok=await write(token);
 assert.equal(ok.status,200);
 assert.deepEqual((await ok.json()).preferences,settings);
 const store=await db();
 assert.equal((await store.all("SELECT account_id FROM premium_delivery_preferences WHERE account_id=?",premium)).length,1);

 assert.equal((await write(await sign(free))).status,403);
 process.env.RADAR_API_KEYS="operator-key-with-24-plus-chars";
 assert.equal((await write("operator-key-with-24-plus-chars")).status,403);
 delete process.env.RADAR_API_KEYS;
 assert.equal((await write("sf_pro_notarealkey")).status,403);
});

test("cookie-authenticated preference writes still need the same-origin guard",async()=>{
 const {cookie}=await session("cookie-premium@example.com",true);
 const settings={weeklyDigest:false,alertFrequency:"off" as const,topics:[],regions:[]};
 const post=(withOrigin:boolean,authorization?:string)=>digestPost(new Request(origin+"/api/digest",{method:"POST",
  headers:{cookie,"content-type":"application/json",...(withOrigin?{origin}:{}),...(authorization?{authorization}:{})},
  body:JSON.stringify({action:"preferences",preferences:settings})}));
 assert.equal((await post(false)).status,403);
 assert.equal((await post(false,"Basic invalid")).status,403);
 assert.equal((await post(false,"Bearer eyJhbGciOiJSUzI1NiJ9.e30.invalid")).status,403);
 assert.equal((await post(true)).status,200);
});
