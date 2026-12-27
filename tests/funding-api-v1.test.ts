import assert from "node:assert/strict";
import test from "node:test";
import {POST as verifyLink} from "../app/api/auth/magic-link/verify/route";
import {GET as list,POST as create} from "../app/api/v1/agency-keys/route";
import {DELETE as revoke} from "../app/api/v1/agency-keys/[id]/route";
import {GET as search} from "../app/api/v1/search/route";
import {GET as details} from "../app/api/v1/details/[id]/route";
import {POST as recommend} from "../app/api/v1/recommend/route";
import {POST as report} from "../app/api/v1/report/route";
import {GET as updates} from "../app/api/v1/updates/route";
import {GET as legacySearch} from "../app/api/catalog/route";
import {POST as legacyAssistant} from "../app/api/assistant/route";
import {issueAccountLink,readAccount,takeCapturedAccountLink} from "../lib/accounts";
import {proKeyHash,recordBillingEvent,rememberBillingCustomer} from "../lib/billing-state";
import {db} from "../lib/database";
import {plans} from "../lib/plans";
import {fundingDetails} from "../lib/store";
import {dayMs,meterUsage,usageIdentity,usageReport} from "../lib/usage";

const origin="https://startfund.example";
Object.assign(process.env,{RADAR_DB_PATH:":memory:",BETTER_AUTH_URL:origin,
 BETTER_AUTH_SECRET:"test-only-better-auth-secret-with-32-bytes",REGISTRATION_MODE:"open",
 STRIPE_SECRET_KEY:"sk_test_mock",STRIPE_WEBHOOK_SECRET:"whsec_mock",STRIPE_PRICE_ID:"price_pro"});
const request=(path:string,{key,cookie,method="GET",body}:{
 key?:string;cookie?:string;method?:string;body?:unknown
}={})=>new Request(origin+path,{method,headers:{
 ...(key?{authorization:"Bearer "+key}:{}),...(cookie?{cookie}:{}),
 ...(body!==undefined?{"content-type":"application/json",origin}:{}),
 },...(body!==undefined?{body:JSON.stringify(body)}:{})});
const params=(id:string)=>({params:Promise.resolve({id})});
const profile={name:"Example",description:"Software for industrial energy efficiency",sector:"Climate software",
 stage:"Pre-seed",needs:["Grant"],companyCountry:"GB"};
const agency=(name:string,scopes:string[],slug="example-agency")=>({agency:slug,name,scopes});

async function session(email:string){
 assert.equal(await issueAccountLink({email},new Headers()),"accepted");
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verifyLink(new Request(origin+"/api/auth/magic-link/verify",{
  method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!}),
 }));
 const cookie=response.headers.getSetCookie().find(x=>x.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(request("/",{cookie}).headers);
 assert.ok(user);
 return {cookie,id:user.id};
}
const createKey=(cookie:string,body:unknown)=>create(request("/api/v1/agency-keys",{cookie,method:"POST",body}));

test("v1 funding endpoints enforce paid ownership and agency scopes, and count shared-meter usage per key",async t=>{
 const alice=await session("agency-alice@example.com"),bob=await session("agency-bob@example.com");
 assert.equal((await createKey(alice.cookie,agency("reader",["funding:read"]))).status,403);
 await rememberBillingCustomer("test",alice.id,"alice");
 await rememberBillingCustomer("test",bob.id,"bob");
 await recordBillingEvent("test","a1",1,"alice","alice-sub","active","Pro");
 await recordBillingEvent("test","b1",1,"bob","bob-sub","active","Premium");

 assert.equal((await createKey(alice.cookie,agency("bad scope",["admin:write"]))).status,400);
 const created=await createKey(alice.cookie,agency("reader",["funding:read"]));
 assert.equal(created.status,201);
 assert.equal(created.headers.get("cache-control"),"no-store");
 const reader=await created.json();
 const writer=await (await createKey(alice.cookie,agency("reports",["funding:recommend","funding:report","funding:updates"],"another-agency"))).json();
 assert.match(reader.key,/^sf_agency_[\w-]{43}$/);
 const store=await db();
 assert.equal((await store.all("SELECT key_hash FROM agency_api_keys WHERE id=?",reader.id))[0].key_hash,proKeyHash(reader.key));
 assert.deepEqual(await (await list(request("/api/v1/agency-keys",{cookie:bob.cookie}))).json(),{keys:[]});
 assert.equal((await list(request("/api/v1/agency-keys",{key:reader.key}))).status,401);
 assert.equal((await revoke(request("/api/v1/agency-keys/"+reader.id,{cookie:bob.cookie,method:"DELETE"}),params(reader.id))).status,404);
 assert.equal((await search(request("/api/v1/search",{cookie:alice.cookie}))).status,401);
 assert.equal((await report(request("/api/v1/report",{key:reader.key,method:"POST",body:{profile}}))).status,403);
 assert.equal((await details(request("/api/v1/details/example",{key:writer.key}),params("example"))).status,403);
 assert.equal((await legacyAssistant(request("/api/assistant",{key:writer.key,method:"POST",body:{action:"builder_bundle"}}))).status,403);
 assert.equal(await usageIdentity(request("/catalog",{key:reader.key})),null);

 t.mock.method(globalThis,"fetch",()=>{throw new Error("Offline test");});
 const fetchedAt=new Date().toISOString(),listing={id:"example",title:"Industrial energy efficiency grant",kind:"Grant",
  region:"UK",source:"UK Find a Grant",url:"https://example.com/grant",deadline:"2030-01-01",amount:10000,currency:"GBP",
  eligibility:"UK companies",status:"Open",fetchedAt};
 const another={...listing,id:"example-2",url:"https://example.com/grant-2"};
 await store.run("INSERT INTO sources VALUES (?,?,?)",listing.source,fetchedAt,JSON.stringify([listing,another]));
 await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",listing.id,listing.source,null,JSON.stringify(listing));
 await store.run("INSERT INTO topical_cache VALUES (?,?,?)","test-topical",Date.now()+dayMs,JSON.stringify([another]));
 await store.run("INSERT INTO opportunity_suggestions VALUES (?,?,?,?,?)","pending","pending",fetchedAt,null,
  JSON.stringify({name:"Unreviewed",url:"https://example.com/draft"}));
 const searchPath="/api/v1/search?source=UK+Find+a+Grant&limit=1";
 const page=await search(request(searchPath,{key:reader.key}));
 assert.equal(page.status,200);
 assert.equal((await page.json()).nextOffset,1);
 const second=await (await search(request(searchPath+"&offset=1",{key:reader.key}))).json();
 assert.equal(second.nextOffset,null);
 const detail=await (await details(request("/api/v1/details/"+second.opportunities[0].id,{key:reader.key}),params(second.opportunities[0].id))).json();
 assert.equal(detail.type,"opportunity");
 assert.equal(detail.opportunity.id,second.opportunities[0].id);
 assert.equal(detail.opportunity.trackRecord.score,null);
 assert.equal((await details(request("/api/v1/details/community-pending",{key:reader.key}),params("community-pending"))).status,404);
 assert.equal((await legacySearch(request("/api/catalog?source=UK+Find+a+Grant",{key:reader.key}))).status,200);

 const recommended=await recommend(request("/api/v1/recommend",{key:writer.key,method:"POST",body:{profile}}));
 assert.equal(recommended.status,200);
 const recommendation=await recommended.json();
 assert.ok(recommendation.projectCheck.routes.length>0);
 assert.equal(typeof recommendation.potential.summary,"string");
 const reported=await report(request("/api/v1/report",{key:writer.key,method:"POST",body:{profile}}));
 assert.equal(reported.status,200);
 const payload=await reported.json();
 assert.ok(payload.report.routes.flatMap((r:{matches:{trackRecord:unknown}[]})=>r.matches).some((m:{trackRecord:unknown})=>m.trackRecord));
 assert.match(payload.markdown,/# Funding report/);
 await store.run("INSERT INTO signal_events(signal_id,source,observed,data) VALUES (?,?,?,?)",listing.id,listing.source,fetchedAt,
  JSON.stringify({id:listing.id,title:listing.title,url:listing.url,kind:"Newly observed",observed:fetchedAt}));
 const updated=await (await updates(request("/api/v1/updates?limit=1",{key:writer.key}))).json();
 assert.equal(updated.events[0].id,listing.id);
 assert.equal(typeof updated.cursor,"string");
 assert.equal((await updates(request("/api/v1/updates?cursor=9007199254740992",{key:writer.key}))).status,400);

 const identity=await usageIdentity(request(searchPath,{key:writer.key}),undefined,{acceptAgency:true});
 assert.ok(identity);
 const today=Math.floor(Date.now()/dayMs)*dayMs;
 await store.run("INSERT INTO usage_daily VALUES (?,?,?,?,?,?,?,?)",today,"account:"+alice.id,"scan","browser-fixture",
  plans.Pro.scan,identity.ip,today,"Pro");
 assert.equal((await recommend(request("/api/v1/recommend",{key:writer.key,method:"POST",body:{profile}}))).status,429);
 const aggregate=await usageReport();
 assert.ok(aggregate.endpoints.some(row=>row.endpoint==="v1:search"&&row.runs===2));
 const keys=(await (await list(request("/api/v1/agency-keys",{cookie:alice.cookie}))).json()).keys;
 assert.deepEqual(keys.map(({agency,requests,revokedAt}:{agency:string;requests:number;revokedAt:null})=>({agency,requests,revokedAt})),
  [{agency:"another-agency",requests:3,revokedAt:null},{agency:"example-agency",requests:5,revokedAt:null}]);
 assert.ok(keys.every((key:object)=>!("key" in key)&&!("key_hash" in key)));

 assert.equal((await revoke(request("/api/v1/agency-keys/"+reader.id,{cookie:alice.cookie,method:"DELETE"}),params(reader.id))).status,204);
 assert.equal((await search(request(searchPath,{key:reader.key}))).status,401);
 await recordBillingEvent("test","a2",2,"alice","alice-sub","canceled","Pro");
 assert.equal((await updates(request("/api/v1/updates",{key:writer.key}))).status,401);
 assert.equal((await list(request("/api/v1/agency-keys",{cookie:alice.cookie}))).status,403);

 // Lifetime totals are independent of the daily journal's retention window.
 await meterUsage({actor:"visitor:prune",plan:"Free",ip:"prune"},"catalog","prune",today+40*dayMs);
 assert.deepEqual((await store.all("SELECT requests FROM agency_api_keys ORDER BY agency")).map(row=>row.requests),[3,5]);
});

test("funding details prefer the refreshed listing over an unexpired topical copy",async()=>{
 const store=await db();
 const current={id:"grants-gov-refreshed",source:"Grants.gov",kind:"Grant",title:"Refreshed deadline",
  url:"https://example.com/refreshed",deadline:"2027-03-01",fetchedAt:"2026-12-06T10:00:00Z"};
 const stale={...current,deadline:"2027-02-01",fetchedAt:"2026-12-06T09:45:00Z",description:"Cached description"};
 await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",current.id,current.source,null,JSON.stringify(current));
 await store.run("INSERT INTO topical_cache VALUES (?,?,?)","test-stale-topical",Date.now()+dayMs,JSON.stringify([stale]));
 const detail=await fundingDetails(current.id);
 assert.equal(detail?.type,"opportunity");
 assert.equal(detail.opportunity.deadline,current.deadline);
});

test("funding details preserve the requested UK Find a Grant listing identity",async()=>{
 const store=await db();
 const find={id:"find-a-grant-identity",source:"UK Find a Grant",kind:"Grant",title:"Matching competition",
  url:"https://example.com/find-a-grant",deadline:"2027-03-01T12:00:00Z",fetchedAt:"2026-12-06T10:00:00Z",subdivisions:["GB-SCT"]};
 const innovate={...find,id:"innovate-uk-identity",source:"Innovate UK",url:"https://example.com/innovate-uk",deadline:"2027-03-01",subdivisions:[]};
 for(const row of [find,innovate])
  await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",row.id,row.source,null,JSON.stringify(row));
 const detail=await fundingDetails(find.id);
 assert.equal(detail?.type,"opportunity");
 assert.equal(detail.opportunity.id,find.id);
 assert.equal(detail.opportunity.source,find.source);
 assert.equal(detail.opportunity.url,find.url);
 assert.equal(detail.opportunity.deadline,find.deadline);
 assert.deepEqual(detail.opportunity.subdivisions,find.subdivisions);
});
