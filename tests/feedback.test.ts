import assert from "node:assert/strict";
import test from "node:test";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="https://startfund.example";
process.env.BETTER_AUTH_SECRET="test-only-feedback-secret-32-bytes";
process.env.REGISTRATION_MODE="open";

import {db} from "../lib/database";
import {listOpenTickets,listTickets,pingTeam,resolveTicket,submitTicket,type TicketInput} from "../lib/feedback";
import {issueAccountLink,readAccount,takeCapturedAccountLink} from "../lib/accounts";
import {POST as verify} from "../app/api/auth/magic-link/verify/route";
import {dayMs,meterUsage} from "../lib/usage";
import {plans} from "../lib/plans";

const origin="https://startfund.example";
async function reset(){
 const store=await db();
 await store.run("DELETE FROM agent_tickets");
 await store.run("DELETE FROM usage_daily WHERE action='feedback'");
 await store.run("DELETE FROM usage_network WHERE action='feedback'");
 await store.run("DELETE FROM usage_bursts WHERE action='feedback'");
}
async function account(name:string){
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
 return {id:user.id,cookie};
}
const post=(cookie:string|undefined,body:unknown)=>new Request(origin+"/api/feedback",{method:"POST",
 headers:{...(cookie?{cookie}:{}),"content-type":"application/json",origin},body:JSON.stringify(body)});
// Dynamic import is intentional: the route module must load after the test DB env
// (RADAR_DB_LOCAL) is set, and this exercises the route's module-load + auth boundary.
const route=async()=>(await import("../app/api/feedback/route")).POST;
const base:TicketInput={kind:"feedback",message:"The catalog is great",account:"acc-1",consent:true};

test("submitTicket rejects unless consent is exactly true",async()=>{
 await reset();
 const denied=await submitTicket({...base,consent:false});
 assert.equal(denied.ok,false);
 if(!denied.ok)assert.match(denied.error,/consent/i,"the rejection must name consent");
 const missing=await submitTicket({kind:"feedback",message:"hi",account:"acc-1"});
 assert.equal(missing.ok,false,"a missing consent field is not consent");
 const rows=await (await db()).all("SELECT id FROM agent_tickets");
 assert.equal(rows.length,0,"rejected tickets are never stored");
});

test("submitTicket validates kind, and severity is only valid for kind=ticket",async()=>{
 await reset();
 const badKind=await submitTicket({...base,kind:"bug"});
 assert.equal(badKind.ok,false);
 const severityOnFeedback=await submitTicket({...base,kind:"feedback",severity:"high"});
 assert.equal(severityOnFeedback.ok,false,"severity is meaningless outside a ticket");
 const badSeverity=await submitTicket({kind:"ticket",message:"broken",account:"acc-1",severity:"urgent",consent:true});
 assert.equal(badSeverity.ok,false);
 const good=await submitTicket({kind:"ticket",message:"broken",account:"acc-1",severity:"high",consent:true});
 assert.ok(good.ok);
});

test("submitTicket rejects relatedUrl that is not a parseable https URL",async()=>{
 await reset();
 for(const relatedUrl of ["http://example.test/page","not a url","ftp://example.test/x"]){
  const denied=await submitTicket({...base,relatedUrl});
  assert.equal(denied.ok,false,`${relatedUrl} must be rejected`);
 }
 const good=await submitTicket({...base,kind:"dispute",relatedUrl:"https://example.test/listing/1"});
 assert.ok(good.ok);
});

test("submitTicket rejects an empty or oversized message",async()=>{
 await reset();
 assert.equal((await submitTicket({...base,message:"   "})).ok,false);
 assert.equal((await submitTicket({...base,message:"x".repeat(4001)})).ok,false);
 assert.ok((await submitTicket({...base,message:"x".repeat(4000)})).ok);
});

test("a ticket whose relatedUrl names a tracked link sets reported=1 so it's checked first",async()=>{
 await reset();
 const store=await db();
 await store.run("INSERT INTO link_checks(url,state,checked,next_check) VALUES ('https://example.test/o/2','ok','2026-01-01T00:00:00.000Z','2027-01-01T00:00:00.000Z')");
 const result=await submitTicket({kind:"ticket",message:"Link doesn't work",account:"acc-9",relatedUrl:"https://example.test/o/2",consent:true});
 assert.ok(result.ok);
 const [row]=await store.all("SELECT reported FROM link_checks WHERE url='https://example.test/o/2'");
 assert.equal(row.reported,1);
 // An unrelated or unknown url is a no-op: there's no row to flag.
 const other=await submitTicket({...base,relatedUrl:"https://example.test/never-seen",consent:true});
 assert.ok(other.ok);
});

test("the happy path stores an open SF-prefixed ticket bound to the account",async()=>{
 await reset();
 const now=Date.UTC(2026,11,23,9,30);
 const result=await submitTicket({kind:"dispute",message:" This deadline is wrong ",account:"acc-42",relatedUrl:"https://example.test/o/1",consent:true},{now:()=>now});
 assert.ok(result.ok);
 assert.match(result.ticketId,/^SF-[0-9a-f]{8}$/,"ticket ids read as SF-xxxxxxxx");
 const [row]=await (await db()).all("SELECT * FROM agent_tickets WHERE id=?",result.ticketId);
 assert.ok(row);
 assert.equal(row.kind,"dispute");
 assert.equal(row.status,"open");
 assert.equal(row.account,"acc-42","the ticket is bound to the authenticated account");
 assert.equal(row.message,"This deadline is wrong","the message is trimmed");
 assert.equal(row.relatedUrl,"https://example.test/o/1");
 assert.equal(row.created,new Date(now).toISOString());
 assert.equal(row.reviewed,null);
});

test("pingTeam swallows a throwing transport and never fails a submission",async t=>{
 await reset();
 const result=await submitTicket(base);
 assert.ok(result.ok);
 await pingTeam(result.ticket,{fetch:async()=>{throw new Error("transport down");}});
 const POST=await route();
 process.env.RESEND_API_KEY="fake-test-key";
 process.env.RADAR_EMAIL_FROM="Startfund <test@example.test>";
 const user=await account("ping-throws");
 // Mocked after the account exists so nothing in this test can reach the network.
 t.mock.method(globalThis,"fetch",async()=>{throw new Error("Offline test");});
 try{
  const response=await POST(post(user.cookie,{kind:"feedback",message:"ping must not block",userConsent:true}));
  assert.equal(response.status,201,"a failing team ping must never fail the submission");
  const body=await response.json() as {ticketId:string};
  assert.match(body.ticketId,/^SF-/);
 }finally{
  delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;
 }
});

test("pingTeam logs why Resend refused the email, without the addresses in its message",async t=>{
 await reset();
 const result=await submitTicket(base);
 assert.ok(result.ok);
 const logged=t.mock.method(console,"error",()=>{});
 process.env.RESEND_API_KEY="fake-test-key";
 process.env.RADAR_EMAIL_FROM="Startfund <test@example.test>";
 try{
  await pingTeam(result.ticket,{fetch:async()=>Response.json({name:"validation_error",message:"test@example.test is not verified"},{status:403})});
  await pingTeam(result.ticket,{fetch:async()=>new Response("bad gateway",{status:502})});
  assert.deepEqual(logged.mock.calls.map(call=>call.arguments),[
   ["Team feedback ping failed","Resend HTTP 403 validation_error"],["Team feedback ping failed","Resend HTTP 502"]]);
 }finally{
  delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;
 }
});

test("pingTeam is skipped silently without mail config and posts to Resend with it",async()=>{
 await reset();
 const result=await submitTicket({kind:"ticket",message:"Broken search",account:"acc-7",severity:"high",consent:true});
 assert.ok(result.ok);
 delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;
 let calls=0;
 await pingTeam(result.ticket,{fetch:async()=>{calls+=1;return new Response("{}");}});
 assert.equal(calls,0,"no mail config means no ping at all");
 process.env.RESEND_API_KEY="fake-test-key";
 process.env.RADAR_EMAIL_FROM="Startfund <test@example.test>";
 process.env.TEAM_ALERTS_EMAIL="team@example.test";
 const sent:Array<{url:string;init:RequestInit}> =[];
 await pingTeam(result.ticket,{fetch:async(url,init)=>{sent.push({url:String(url),init:init!});return new Response("{}");}});
 assert.equal(sent.length,1);
 assert.equal(sent[0].url,"https://api.resend.com/emails");
 const body=JSON.parse(String(sent[0].init.body)) as {from:string;to:string[];subject:string;text:string};
 assert.equal(body.to[0],"team@example.test");
 assert.equal(body.subject,"[Startfund] ticket "+result.ticket.id);
 for(const expected of ["ticket",result.ticket.id,"acc-7","high","Broken search","Review: /admin"])
  assert.ok(body.text.includes(expected),`the ping body must carry ${expected}`);
 delete process.env.TEAM_ALERTS_EMAIL;delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM;
});

test("listTickets parses rows defensively, skips corrupt ones, newest first",async()=>{
 await reset();
 const older=await submitTicket({...base,message:"older"},{now:()=>Date.UTC(2026,11,20)});
 const newer=await submitTicket({...base,message:"newer"},{now:()=>Date.UTC(2026,11,21)});
 assert.ok(older.ok&&newer.ok);
 await (await db()).run("INSERT INTO agent_tickets(id,kind,status,account,severity,relatedUrl,message,created) VALUES ('SF-corrupt','bogus','open','acc-9',NULL,NULL,'corrupt','2026-12-22T00:00:00.000Z')");
 const tickets=await listTickets(10);
 assert.deepEqual(tickets.map(ticket=>ticket.id),[newer.ticketId,older.ticketId],"the corrupt row is skipped, newest first");
 const open=await listOpenTickets();
 assert.deepEqual(open.map(ticket=>ticket.id),[newer.ticketId,older.ticketId]);
});

test("resolveTicket marks the ticket resolved with a review timestamp",async()=>{
 await reset();
 const result=await submitTicket(base);
 assert.ok(result.ok);
 assert.equal(await resolveTicket(result.ticketId),true,"the open ticket resolves");
 const [ticket]=await listTickets(10);
 assert.equal(ticket.status,"resolved");
 assert.ok(ticket.reviewed,"reviewed is stamped");
 assert.equal(await resolveTicket(result.ticketId),false,"an already resolved ticket does not resolve again");
 assert.equal((await listOpenTickets()).length,0,"resolved tickets leave the open queue");
});

test("POST /api/feedback needs a signed-in account and a valid consented body",async()=>{
 await reset();
 const POST=await route();
 const anonymous=await POST(post(undefined,{kind:"feedback",message:"hi",userConsent:true}));
 assert.equal(anonymous.status,401,"feedback is account-gated");
 const user=await account("route-gates");
 const noConsent=await POST(post(user.cookie,{kind:"feedback",message:"hi"}));
 assert.equal(noConsent.status,400);
 const refused=await POST(post(user.cookie,{kind:"feedback",message:"hi",userConsent:false}));
 assert.equal(refused.status,400);
 assert.equal((await refused.json()).error,"User consent is required before submitting feedback.");
 const invalid=await POST(post(user.cookie,{kind:"complaint",message:"hi",userConsent:true}));
 assert.equal(invalid.status,400,"an unknown kind is rejected");
 const rows=await (await db()).all("SELECT id FROM agent_tickets");
 assert.equal(rows.length,0,"rejected requests store nothing");
});

test("POST /api/feedback stores the ticket for the signed-in account and returns 201",async()=>{
 await reset();
 const POST=await route();
 const user=await account("route-happy");
 const response=await POST(post(user.cookie,{kind:"dispute",message:"Wrong deadline",relatedUrl:"https://example.test/o/9",userConsent:true}));
 assert.equal(response.status,201);
 const body=await response.json() as {ticketId:string};
 assert.match(body.ticketId,/^SF-/);
 const [ticket]=await listTickets(10);
 assert.equal(ticket.id,body.ticketId);
 assert.equal(ticket.account,user.id,"the ticket binds to the authenticated account, not the request body");
 assert.equal(ticket.kind,"dispute");
 assert.equal(ticket.status,"open");
});

test("the feedback action meters Free at 5/day and Pro at 20/day",async()=>{
 assert.equal(plans.Free.feedback,5);
 assert.equal(plans.Pro.feedback,20);
 const now=Date.UTC(2026,11,23,12);
 const freeQuota={actor:"account:free-feedback",ip:"free-feedback-ip",plan:"Free"} as const;
 for(let i=0;i<5;i++)assert.equal((await meterUsage(freeQuota,"feedback","feedback",now+i*60_000)).allowed,true);
 assert.deepEqual(await meterUsage(freeQuota,"feedback","feedback",now+5*60_000),{allowed:false,bucket:"daily",retryAfter:(dayMs-12*3_600_000-5*60_000)/1000});
 const proQuota={actor:"account:pro-feedback",ip:"pro-feedback-ip",plan:"Pro"} as const;
 for(let i=0;i<20;i++)assert.equal((await meterUsage(proQuota,"feedback","feedback",now+i*60_000)).allowed,true);
 assert.deepEqual(await meterUsage(proQuota,"feedback","feedback",now+20*60_000),{allowed:false,bucket:"daily",retryAfter:(dayMs-12*3_600_000-20*60_000)/1000});
});
