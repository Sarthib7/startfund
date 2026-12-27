import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET as preferences,POST as update } from "../app/api/digest/route";
import { GET as unsubscribePage,POST as unsubscribe } from "../app/api/digest/unsubscribe/route";
import { GET as cron } from "../app/api/cron/premium-delivery/route";
import { POST as verify } from "../app/api/auth/magic-link/verify/route";
import { issueAccountLink,readAccount,takeCapturedAccountLink } from "../lib/accounts";
import { recordBillingEvent,rememberBillingCustomer } from "../lib/billing-state";
import { db } from "../lib/database";
import { demo } from "../lib/domain";
import { premiumMailPayload,runPremiumDelivery } from "../lib/premium-delivery";
import { deliveryDayMs,premiumPreferences,savePremiumPreferences,type DeliverySettings } from "../lib/premium-preferences";
import { addProduct,listProducts,removeProduct } from "../lib/products";
import { save } from "../lib/store";
import proxy from "../proxy";

const origin="https://startfund.example";
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL=origin;
process.env.BETTER_AUTH_SECRET="test-only-delivery-auth-secret-32-bytes";
process.env.REGISTRATION_MODE="open";
process.env.RESEND_API_KEY="fake-test-key";
process.env.RADAR_EMAIL_FROM="Startfund <test@example.test>";
process.env.STRIPE_SECRET_KEY="sk_test_mock";
process.env.STRIPE_WEBHOOK_SECRET="whsec_mock";
process.env.STRIPE_PRICE_ID="price_pro";
process.env.STRIPE_PREMIUM_PRICE_ID="price_premium";
process.env.CRON_SECRET="test-cron-secret";
delete process.env.PREMIUM_DAILY_SEND_CAP;

async function account(name:string,premium:boolean){
 const email=name+"@example.test";
 await issueAccountLink({email},new Headers());
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 const response=await verify(new Request(origin+"/api/auth/magic-link/verify",{
  method:"POST",headers:{origin},body:new URLSearchParams({token:new URL(link).searchParams.get("token")!}),
 }));
 const cookie=response.headers.getSetCookie().find(value=>value.includes("startfund-account.session_token="))?.split(";")[0];
 assert.ok(cookie);
 const user=await readAccount(new Headers({cookie}));
 assert.ok(user);
 if(premium){
  await rememberBillingCustomer("test",user.id,"cus_"+name);
  await recordBillingEvent("test","evt_"+name,1,"cus_"+name,"sub_"+name,"active","Premium");
 }
 return {id:user.id,cookie,email};
}
const settings:DeliverySettings={weeklyDigest:true,alertFrequency:"daily",regions:["US"],topics:["clean energy"]};
const date=Date.UTC(2026,10,25);
const fast=async()=>{};
const prefs=(cookie:string,data?:DeliverySettings,requestOrigin=origin)=>new Request(origin+"/api/digest",data?
 {method:"POST",headers:{cookie,origin:requestOrigin,"content-type":"application/json"},body:JSON.stringify({action:"preferences",preferences:data})}:{headers:{cookie}});
const optOut=(url:string)=>new Request(url,{method:"POST",body:new URLSearchParams({"List-Unsubscribe":"One-Click"})});

async function journal(id:string,region:string,title:string,url="https://example.test/"+id,metadata:object={}){
 const observed=new Date(date).toISOString();
 await (await db()).run("INSERT INTO signals VALUES (?,?,?,?)",id,"Official source",observed,
  JSON.stringify({id,source:"Official source",observed,title,url,kind:"Newly observed",region,topicText:"Energy efficiency",...metadata}));
}

test("Premium preferences default to the saved profile, and a signed one-click link opts out without a session",async()=>{
 const premium=await account("settings-premium",true),free=await account("settings-free",false);
 await save("account:"+premium.id,{...demo,sector:"Climate tech",region:"DE"},{matches:[],warnings:[],scannedAt:new Date(date).toISOString()});
 assert.deepEqual((await (await preferences(prefs(premium.cookie))).json()).preferences,
  {weeklyDigest:false,alertFrequency:"off",topics:["Climate tech"],regions:["DE"]});
 assert.equal((await update(prefs(free.cookie,settings))).status,403);
 assert.equal((await update(prefs(premium.cookie,settings,"https://other.test"))).status,403);
 assert.deepEqual(await (await update(prefs(premium.cookie,settings))).json(),{preferences:settings});
 const store=await db();
 await store.run("UPDATE premium_delivery_streams SET next_at=? WHERE account_id=?",date,premium.id);
 await journal("unsubscribe-preview","US","Clean energy grant");
 const urls:string[]=[];
 await runPremiumDelivery({clock:()=>date,limit:1,pause:fast,send:async mail=>{
  urls.push(mail.unsubscribe);
  const payload=premiumMailPayload("Startfund <test@example.test>",mail);
  assert.deepEqual(payload.headers,{
   "List-Unsubscribe":`<${mail.unsubscribe}>`,"List-Unsubscribe-Post":"List-Unsubscribe=One-Click",
  });
  return 200;
 }});
 assert.equal(urls.length,1);
 const url=urls[0];
 assert.equal((await proxy(new NextRequest(url))).status,200);
 assert.match(await unsubscribePage(new Request(url)).text(),/Unsubscribe/);
 assert.equal((await premiumPreferences(premium.id)).weeklyDigest,true);
 const bad=new URL(url),token=bad.searchParams.get("token")!;
 bad.searchParams.set("token",token.slice(0,-1)+(token.endsWith("A")?"B":"A"));
 assert.equal((await unsubscribe(optOut(bad.href))).status,404);
 assert.equal((await unsubscribe(optOut(url))).status,200);
 assert.equal((await unsubscribe(optOut(url))).status,200);
 assert.deepEqual(await premiumPreferences(premium.id),{...settings,weeklyDigest:false,alertFrequency:"off"});
 assert.deepEqual(await store.all("SELECT kind FROM premium_delivery_streams WHERE account_id=?",premium.id),[]);
 assert.equal((await store.all("SELECT count(*) AS count FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",premium.id))[0].count,0);
 assert.equal((await update(prefs(premium.cookie,settings))).status,200);
 assert.equal((await unsubscribe(optOut(url))).status,404);
 await update(prefs(premium.cookie,{...settings,weeklyDigest:false,alertFrequency:"off"}));
});

test("daily job filters the journal and entitlement, queues excess, and resumes once the budget resets",async()=>{
 const premium=await account("delivery-premium",true),free=await account("delivery-free",false),downgraded=await account("delivery-downgraded",true);
 const start=date+3*deliveryDayMs;
 await journal("old-funding","US","Historic clean energy grant");
 for(const id of [premium.id,free.id,downgraded.id])await savePremiumPreferences(id,settings,start);
 await journal("new-funding","US","New clean energy grant");
 await journal("wrong-topic","US","Student scholarship");
 await journal("wrong-region","UK","Clean energy UK grant");
 await journal("global-deadline","Global","Global clean energy program");
 await journal("invalid-link","US","Clean energy unsafe link","http://example.test/outside");
 const first=start+7*deliveryDayMs+15*60*60*1000;
 const messages:Array<{id:string;recipient:string;subject:string;html:string}>=[];
 const send:NonNullable<Parameters<typeof runPremiumDelivery>[0]>["send"]=async(mail,id)=>{
  messages.push({id,recipient:mail.to,subject:mail.subject,html:mail.html});return 200;
 };
 const opts={limit:1,pause:fast,send};
 assert.deepEqual(await runPremiumDelivery({...opts,clock:()=>first}),
  {state:"ran",queued:4,attempted:1,sent:1,failed:0,rateLimited:false});
 assert.equal((await runPremiumDelivery({...opts,clock:()=>first})).attempted,0);
 await recordBillingEvent("test","evt_downgrade",2,"cus_delivery-downgraded","sub_delivery-downgraded","canceled","Premium");
 const next=first+deliveryDayMs-60*60*1000;
 assert.equal((await runPremiumDelivery({...opts,clock:()=>next})).sent,1);
 const other=await runPremiumDelivery({...opts,clock:()=>next+deliveryDayMs});
 assert.equal(other.failed,0);
 const actual=messages.filter(mail=>mail.recipient===premium.email);
 assert.deepEqual(actual.map(mail=>mail.subject).sort(),["Your Startfund funding alerts","Your Startfund weekly digest"]);
 assert.equal(new Set(messages.map(mail=>mail.id)).size,messages.length);
 assert.ok(messages.every(mail=>mail.recipient!==free.email));
 assert.ok(messages.filter(mail=>mail.recipient===downgraded.email).length<=1);
 for(const mail of messages){
  assert.match(mail.html,/New clean energy grant/);
  assert.match(mail.html,/Global clean energy program/);
  assert.doesNotMatch(mail.html,/Historic|scholarship|UK grant|unsafe link/);
 }
 assert.deepEqual(await (await db()).all("SELECT id FROM premium_delivery_outbox WHERE state='pending'"),[]);
 await savePremiumPreferences(premium.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("cron rejects missing credentials and the default and configured daily caps leave excess queued",async t=>{
 const owner=await account("quota-premium",true);
 const runUrl=origin+"/api/cron/premium-delivery";
 assert.equal((await cron(new Request(runUrl))).status,401);
 assert.equal((await cron(new Request(runUrl,{headers:{authorization:"Bearer invalid"}}))).status,401);
 const today=date+30*deliveryDayMs;
 await savePremiumPreferences(owner.id,settings,today);
 const store=await db();
 const [{revision}]=await store.all("SELECT revision FROM premium_delivery_preferences WHERE account_id=?",owner.id);
 await store.batch(Array.from({length:72},(_,i)=>({
  sql:`INSERT INTO premium_delivery_outbox (id,account_id,kind,revision,recipient,subject,html,unsubscribe_url,created_at)
   VALUES (?,?,'alert',?,?,'Test','Test','https://example.test/unsubscribe',?)`,
  args:[`quota-${i}`,owner.id,String(revision),owner.email,today],
 })));
 const ids=new Set<string>();
 const send:NonNullable<Parameters<typeof runPremiumDelivery>[0]>["send"]=async(_mail,id)=>{ids.add(id);return 200;};
 const run=()=>runPremiumDelivery({clock:()=>today,pause:fast,send});
 const [a,b]=await Promise.all([run(),run()]);
 assert.deepEqual([a.state,b.state].sort(),["busy","ran"]);
 assert.equal(ids.size,70);
 assert.equal((await run()).attempted,0);
 const pending=await store.all("SELECT id FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",owner.id);
 assert.equal(pending.length,2);
 t.after(()=>{delete process.env.PREMIUM_DAILY_SEND_CAP;});
 process.env.PREMIUM_DAILY_SEND_CAP="1";
 const limited=await runPremiumDelivery({clock:()=>today+deliveryDayMs,pause:fast,send:async()=>429});
 assert.equal(limited.rateLimited,true);
 assert.ok((await store.all("SELECT first_attempt_at FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",owner.id))
  .every(row=>row.first_attempt_at===null));
 assert.equal((await runPremiumDelivery({clock:()=>today+2*deliveryDayMs,pause:fast,send})).sent,1);
 assert.equal((await runPremiumDelivery({clock:()=>today+2*deliveryDayMs,pause:fast,send})).attempted,0);
 assert.equal(ids.size,71);
 assert.equal((await runPremiumDelivery({clock:()=>today+3*deliveryDayMs,pause:fast,send})).sent,1);
 assert.equal(ids.size,72);
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("an ambiguous send is retried with the identical delivery key and not replayed after the safe window",async()=>{
 const owner=await account("retry-premium",true),today=date+40*deliveryDayMs;
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false},today);
 await journal("retry-funding","US","Clean energy retry grant");
 const attempts:string[]=[];
 const first=await runPremiumDelivery({clock:()=>today+deliveryDayMs,pause:fast,send:async(_mail,id)=>{
  attempts.push(id);throw new Error("Simulated timeout");
 }});
 assert.equal(first.failed,1);
 assert.equal(attempts.length,2);
 assert.equal(attempts[0],attempts[1]);
 await runPremiumDelivery({clock:()=>today+2*deliveryDayMs,pause:fast,send:async(_mail,id)=>{attempts.push(id);return 200;}});
 assert.equal(attempts.length,2);
 const [job]=await (await db()).all("SELECT state FROM premium_delivery_outbox WHERE id=?",attempts[0].replace(/^premium-/,""));
 assert.equal(job.state,"uncertain");
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("Germany-only preferences honor a tender's place of performance over its EU label",async()=>{
 const owner=await account("germany-premium",true),today=date+50*deliveryDayMs;
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,regions:["DE"]},today);
 await journal("french-tender","EU","French clean energy tender",undefined,{source:"TED",countries:["FR"]});
 await journal("german-tender","EU","German clean energy tender",undefined,{source:"TED",countries:["FR","DE"]});
 await journal("eu-call","EU","EU-wide clean energy call");
 const messages:string[]=[];
 await runPremiumDelivery({clock:()=>today+deliveryDayMs,pause:fast,send:async mail=>{messages.push(mail.html);return 200;}});
 assert.equal(messages.length,1);
 assert.match(messages[0],/German clean energy tender/);
 assert.match(messages[0],/EU-wide clean energy call/);
 assert.doesNotMatch(messages[0],/French clean energy tender/);
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("funding emails omit already closed entries and entries expiring in the queue",async()=>{
 const owner=await account("deadline-premium",true),today=date+60*deliveryDayMs;
 const queueAt=today+deliveryDayMs,sendAt=queueAt+deliveryDayMs;
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false},today);
 await journal("closed","US","Closed clean energy grant",undefined,{deliveryClosed:true});
 await journal("past-deadline","US","Already expired clean energy grant",undefined,{deliveryDeadline:new Date(today).toISOString().slice(0,10)});
 await journal("expires-in-queue","US","Expires while queued clean energy grant",undefined,{deliveryDeadline:new Date(sendAt).toISOString()});
 const lastDay=new Date(sendAt).toISOString().slice(0,10);
 await journal("active-deadline","US","Still open clean energy grant",undefined,{deliveryDeadline:lastDay});
 const queued=await runPremiumDelivery({clock:()=>queueAt,limit:0});
 assert.equal(queued.queued,1);
 const [draft]=await (await db()).all("SELECT html FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",owner.id);
 assert.match(String(draft.html),/Expires while queued/);
 assert.doesNotMatch(String(draft.html),/Closed clean|Already expired/);
 const messages:string[]=[];
 await runPremiumDelivery({clock:()=>sendAt,pause:fast,send:async mail=>{messages.push(mail.html);return 200;}});
 assert.equal(messages.length,1);
 assert.match(messages[0],/Still open clean energy grant/);
 assert.ok(messages[0].includes("Due "+lastDay));
 assert.doesNotMatch(messages[0],/Closed clean|Already expired|Expires while queued/);
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("capped deliveries show one item per opportunity with its current deadline",async()=>{
 const owner=await account("extended-deadline-premium",true),today=date+70*deliveryDayMs;
 const queueAt=today+deliveryDayMs,sendAt=queueAt+deliveryDayMs;
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false},today);
 const oldDeadline=new Date(queueAt).toISOString().slice(0,10);
 const extendedDeadline=new Date(sendAt+deliveryDayMs).toISOString().slice(0,10);
 const event={opportunityId:"extended",deliveryDeadline:oldDeadline,kind:"Deadline changed"};
 await journal("extended-event","US","Extended clean energy grant",undefined,event);
 await journal("extended-event-2","US","Extended clean energy grant",undefined,event);
 await journal("shortened-event","US","Shortened clean energy grant",undefined,{opportunityId:"shortened",deliveryDeadline:extendedDeadline});
 const write=(id:string,deadline:string)=>({sql:`INSERT INTO opportunities VALUES (?,?,NULL,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data`,
  args:[id,"Official source",JSON.stringify({deadline,status:"Open"})]});
 const store=await db();
 await store.batch([write("extended",oldDeadline),write("shortened",extendedDeadline)]);
 assert.equal((await runPremiumDelivery({clock:()=>queueAt,limit:0})).queued,1);
 await store.batch([write("extended",extendedDeadline),write("shortened",oldDeadline)]);
 const messages:string[]=[];
 await runPremiumDelivery({clock:()=>sendAt,pause:fast,send:async mail=>{messages.push(mail.html);return 200;}});
 assert.equal(messages.length,1);
 assert.equal(messages[0].match(/Extended clean energy grant/g)?.length,1);
 assert.ok(messages[0].includes("Due "+extendedDeadline));
 assert.doesNotMatch(messages[0],/Shortened clean energy grant/);
});

test("funding alerts include matching funder directory and market trend events",async()=>{
 const owner=await account("funder-alerts-premium",true),today=date+80*deliveryDayMs;
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false},today);
 await journal("trending-market","Global","Clean energy fund raises new vehicle",undefined,{kind:"Market signal"});
 await journal("new-funder","Global","New clean energy VC tracked",undefined,{kind:"Funder newly tracked",countries:["US"]});
 await journal("funder-flip","Global","Clean energy investor registration status changed",undefined,{kind:"Funder status changed",countries:["US"]});
 await journal("offtopic-market","Global","Student loan program news",undefined,{kind:"Market signal"});
 await journal("wrong-region-funder","Global","Clean energy VC outside regions",undefined,{kind:"Funder newly tracked",countries:["CN"]});
 await runPremiumDelivery({clock:()=>today+deliveryDayMs,limit:0});
 const [draft]=await (await db()).all("SELECT html FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",owner.id);
 assert.ok(draft);
 assert.match(String(draft.html),/Clean energy fund raises new vehicle/);
 assert.match(String(draft.html),/New clean energy VC tracked/);
 assert.match(String(draft.html),/registration status changed/);
 assert.doesNotMatch(String(draft.html),/Student loan|outside regions/);
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

// Accounts of earlier tests still get mail.
const onlyNewStreams=async()=>(await db()).batch([{sql:"DELETE FROM premium_delivery_streams"},{sql:"DELETE FROM premium_delivery_outbox WHERE state='pending'"}]);
test("one alert covers every product, names it, lists shared funding once, and drops removed products",async()=>{
 const owner=await account("products-premium",true),other=await account("products-other",true),store=await db();
 await onlyNewStreams();
 const today=date+90*deliveryDayMs,queueAt=today+deliveryDayMs,sendAt=queueAt+60_000;
 const empty={matches:[],warnings:[],scannedAt:new Date(date).toISOString()};
 const water={...demo,name:"Water <Lab>",sector:"Water",description:"Desalination membranes for clean drinking water.",needs:["Grant" as const]};
 const school={...demo,name:"School Desk",sector:"Education",description:"Software that helps teachers plan classroom literacy lessons.",needs:["Grant" as const]};
 const [waterId,schoolId]=await (async()=>{
  for(const profile of [water,school])assert.ok(await addProduct(owner.id,"Premium",profile,empty));
  assert.ok(await addProduct(other.id,"Premium",{...school,name:"Someone else"},empty));
  return (await listProducts(owner.id)).map(({id})=>id);
 })();
 assert.deepEqual((await premiumPreferences(owner.id)).topics,["Water","Education"]);
 // Topics and regions that fit none of it: the products alone decide.
 for(const user of [owner,other])await savePremiumPreferences(user.id,{weeklyDigest:false,alertFrequency:"daily",topics:["quantum sensors"],regions:["UK"]},today);
 const listing=async(id:string,title:string,description:string)=>{
  await store.run("INSERT INTO opportunities VALUES (?,?,NULL,?)",id,"Official source",JSON.stringify({id,title,kind:"Grant",region:"US",source:"Official source",
   url:"https://example.test/"+id,deadline:null,amount:null,currency:"USD",eligibility:description,description,fetchedAt:new Date(today).toISOString(),status:"Open"}));
  await journal("event-"+id,"US",title,undefined,{opportunityId:id});
 };
 await listing("p-water","Desalination membranes for clean drinking water grant","Desalination membranes for drinking water");
 await listing("p-school","Classroom literacy lessons for teachers grant","Education software that helps teachers plan classroom literacy lessons");
 await listing("p-both","Desalination membranes and classroom literacy lessons grant","Clean drinking water desalination membranes; education software for teachers and classroom literacy lessons");
 await journal("event-p-both-again","US","Desalination membranes and classroom literacy lessons grant",undefined,{opportunityId:"p-both",kind:"Deadline changed",deadline:null});
 await listing("p-none","Antarctic penguin census grant","Counting penguins");
 await journal("p-market","US","Education investors raise a new fund",undefined,{kind:"Market signal"});
 assert.equal((await runPremiumDelivery({clock:()=>queueAt,limit:0})).queued,2);
 const line=(html:string,title:string)=>html.split("<li>").filter(part=>part.includes(title)).map(part=>part.split("</li>")[0].split(" · For ")[1]);
 const queued=String((await store.all("SELECT html FROM premium_delivery_outbox WHERE account_id=? AND state='pending'",owner.id))[0].html);
 assert.deepEqual(line(queued,"clean drinking water grant"),["Water &lt;Lab&gt;"]);
 // The same mail is tried again after an error: same id, same words.
 const tries:{id:string;to:string;html:string}[]=[];
 const send=async(mail:{to:string;html:string},id:string)=>{tries.push({id,to:mail.to,html:mail.html});return tries.filter(row=>row.to===mail.to).length===1?500:200;};
 assert.equal((await runPremiumDelivery({clock:()=>sendAt,pause:fast,send})).sent,2);
 const mine=tries.filter(row=>row.to===owner.email),theirs=tries.filter(row=>row.to===other.email);
 assert.equal(mine.length,2);
 assert.deepEqual(mine[0],mine[1]);
 const {html}=mine[0];
 assert.deepEqual(line(html,"clean drinking water grant"),["Water &lt;Lab&gt;"]);
 assert.deepEqual(line(html,"for teachers grant"),["School Desk"]);
 assert.deepEqual(line(html,"membranes and classroom"),["Water &lt;Lab&gt;, School Desk"]);
 assert.deepEqual(line(html,"raise a new fund"),["School Desk"]);
 assert.doesNotMatch(html,/penguin|Someone else/);
 assert.doesNotMatch(theirs[0].html,/Water &lt;|School Desk|clean drinking water grant/);
 assert.equal((await runPremiumDelivery({clock:()=>sendAt+1000,pause:fast,send})).attempted,0);
 // Removed while the next mail waits: what only fitted that product isn't sent.
 await listing("p-water-2","Second desalination membranes for clean drinking water grant","Desalination membranes for drinking water");
 await listing("p-both-2","Second desalination membranes and classroom literacy lessons grant","Clean drinking water desalination membranes; education software for teachers and classroom literacy lessons");
 const nextQueue=queueAt+deliveryDayMs;
 await runPremiumDelivery({clock:()=>nextQueue,limit:0});
 await removeProduct(waterId);
 const later:string[]=[];
 await runPremiumDelivery({clock:()=>nextQueue+60_000,pause:fast,send:async mail=>{if(mail.to===owner.email)later.push(mail.html);return 200;}});
 assert.equal(later.length,1);
 assert.deepEqual(line(later[0],"Second desalination membranes and"),["School Desk"]);
 assert.doesNotMatch(later[0],/Water &lt;|Second desalination membranes for/);
 assert.deepEqual((await listProducts(owner.id)).map(({id})=>id),[schoolId]);
 for(const user of [owner,other])await savePremiumPreferences(user.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});

test("mail queued before products had names is sent as it was",async()=>{
 const owner=await account("before-products",true),today=date+110*deliveryDayMs,store=await db();
 await onlyNewStreams();
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false},today);
 await journal("before-products-event","US","Older clean energy grant");
 await runPremiumDelivery({clock:()=>today+deliveryDayMs,limit:0});
 const [row]=await store.all("SELECT q.id,q.html,i.entries FROM premium_delivery_outbox q JOIN premium_delivery_items i ON i.outbox_id=q.id WHERE q.account_id=? AND q.state='pending'",owner.id);
 const old=(JSON.parse(String(row.entries)) as Record<string,unknown>[]).map(({products:_products,chosen:_chosen,...entry})=>entry);
 await store.run("UPDATE premium_delivery_items SET entries=? WHERE outbox_id=?",JSON.stringify(old),String(row.id));
 const messages:string[]=[];
 await runPremiumDelivery({clock:()=>today+deliveryDayMs+60_000,pause:fast,send:async mail=>{messages.push(mail.html);return 200;}});
 assert.deepEqual(messages,[row.html]);
 await savePremiumPreferences(owner.id,{...settings,weeklyDigest:false,alertFrequency:"off"});
});
