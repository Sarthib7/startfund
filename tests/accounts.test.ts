import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST as linkRoute } from "../app/api/auth/link/route";
import { POST as logoutRoute } from "../app/api/auth/logout/route";
import { GET as confirmRoute,POST as verifyRoute } from "../app/api/auth/magic-link/verify/route";
import { POST as scanRoute } from "../app/api/radar/route";
import { POST as shareRoute } from "../app/api/share/route";
import { accountCallback,issueAccountLink,readAccount,readRadarProfileId,takeCapturedAccountLink,validAccountOrigin } from "../lib/accounts";
import { createBetaInvite } from "../lib/beta-auth";
import { db } from "../lib/database";
import { demo } from "../lib/domain";
import { completedRadar,save,saved } from "../lib/store";
import { usageIdentity } from "../lib/usage";
import proxy from "../proxy";

const origin="https://startfund.test";
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL=origin;
process.env.BETTER_AUTH_SECRET="test-only-better-auth-secret-with-32-bytes";
delete process.env.REGISTRATION_MODE;
delete process.env.STARTER_CREDITS;

const cookie=(response:Response)=>response.headers.getSetCookie()
 .find(value=>value.includes("startfund-account.session_token="))?.split(";")[0];

test("account redirects remain relative after URL normalization",()=>{
 for(const next of ["//outside.test","/\\outside.test","/a/..//outside.test","/%2e%2e//outside.test"])
  assert.equal(accountCallback(next),"/app");
 assert.equal(accountCallback("/a/../catalog?q=funding"),"/catalog?q=funding");
});
test("Vercel accepts a configured account alias only for requests to that alias",()=>{
 const vercel=process.env.VERCEL,aliases=process.env.RADAR_ACCOUNT_ORIGINS;
 const alias="https://startfund-alias.example";
 process.env.VERCEL="1";
 process.env.RADAR_ACCOUNT_ORIGINS=alias;
 const request=(browserOrigin:string,forwardedHost:string,site="same-origin")=>new Request("http://localhost:3100/api/auth/link",{
  method:"POST",headers:{origin:browserOrigin,"x-forwarded-host":forwardedHost,"sec-fetch-site":site},
 });
 try{
  assert.equal(validAccountOrigin(request(alias,"startfund-alias.example")),true);
  assert.equal(validAccountOrigin(request(origin,"startfund-alias.example")),false);
  assert.equal(validAccountOrigin(request("https://untrusted.example","untrusted.example")),false);
  assert.equal(validAccountOrigin(request(alias,"startfund-alias.example","cross-site")),false);
 }finally{
  if(vercel===undefined)delete process.env.VERCEL;else process.env.VERCEL=vercel;
  if(aliases===undefined)delete process.env.RADAR_ACCOUNT_ORIGINS;else process.env.RADAR_ACCOUNT_ORIGINS=aliases;
 }
});
function submitLink(link:string,headers?:HeadersInit){
 const url=new URL(link);
 return verifyRoute(new Request(origin+url.pathname,{
  method:"POST",headers:{origin,...headers},
  body:new URLSearchParams({token:url.searchParams.get("token")!,next:url.searchParams.get("callbackURL")??"/app"}),
 }));
}
function verify(email:string){
 const url=takeCapturedAccountLink(email);
 assert.ok(url);
 return submitLink(url);
}
function requestLink(email:string,code?:string){
 return linkRoute(new Request("http://localhost:3100/api/auth/link",{
  method:"POST",headers:{origin,"content-type":"application/json"},
  body:JSON.stringify({email,code,next:"/catalog"}),
 }));
}

test("invite registration verifies mail, atomically grants credits, and supports account sign-in and sign-out",async t=>{
 const mailFetch=t.mock.method(globalThis,"fetch",async()=>{throw new Error("Test must never send mail");});
 t.after(()=>{ delete process.env.RESEND_API_KEY;delete process.env.RADAR_EMAIL_FROM; });
 process.env.RESEND_API_KEY="test-only-resend";
 process.env.RADAR_EMAIL_FROM="test@example.test";
 const store=await db();
 const email="founder@example.test";
 const invite=await createBetaInvite();
 assert.equal((await requestLink(email.toUpperCase(),invite.code)).status,200);
 assert.deepEqual(await store.all("SELECT email FROM auth_user"),[]);
 assert.equal((await store.all("SELECT used FROM beta_invites"))[0].used,null);
 const registered=await verify(email);
 assert.equal(registered.status,303);
 assert.equal(registered.headers.get("location"),"/catalog");
 const firstCookie=cookie(registered);
 assert.ok(firstCookie);
 const firstHeaders=new Headers({cookie:firstCookie});
 const user=await readAccount(firstHeaders);
 assert.ok(user?.emailVerified);
 assert.equal(user.email,email);
 assert.deepEqual((await store.all("SELECT granted,remaining FROM account_starter_credits WHERE user_id=?",user.id)).map(row=>({...row})),[{granted:1,remaining:1}]);
 assert.equal(typeof (await store.all("SELECT used FROM beta_invites"))[0].used,"number");

 for(const path of ["/app","/catalog","/pricing"])
  assert.equal((await proxy(new NextRequest(origin+path,{headers:firstHeaders}))).status,200);
 assert.equal((await proxy(new NextRequest(origin+"/app"))).status,307);
 for(const path of ["/catalog","/pricing"])assert.notEqual((await proxy(new NextRequest(origin+path))).status,307);
 assert.equal(await readAccount(new Headers({cookie:"startfund-account.session_token=fake"})),null);
 const first=await usageIdentity(new Request(origin+"/api/radar",{headers:firstHeaders}));
 assert.equal(first?.actor,"account:"+user.id);
 assert.equal(first?.plan,"Free");

 assert.equal(await issueAccountLink({email},new Headers()),"accepted");
 const returning=takeCapturedAccountLink(email);
 assert.ok(returning);
 const signedIn=await submitLink(returning,{cookie:firstCookie+"; startfund-profile=old-profile"});
 const secondCookie=cookie(signedIn);
 assert.ok(secondCookie);
 assert.notEqual(secondCookie,firstCookie);
 assert.ok(!signedIn.headers.getSetCookie().some(value=>value.startsWith("startfund-profile=")));
 const second=await usageIdentity(new Request(origin+"/api/radar",{headers:{cookie:secondCookie}}));
 assert.equal(second?.actor,first?.actor);
 assert.equal((await store.all("SELECT * FROM account_starter_credits WHERE user_id=?",user.id)).length,1);
 const unknown=await requestLink("other@example.test",invite.code);
 const known=await requestLink(email,invite.code);
 assert.equal(unknown.status,200);
 assert.equal(await unknown.text(),await known.text());
 assert.equal(takeCapturedAccountLink("other@example.test"),undefined);
 assert.ok(takeCapturedAccountLink(email));
 const signedOut=await logoutRoute(new Request("http://localhost:3100/api/auth/logout",{method:"POST",headers:{cookie:firstCookie,origin}}));
 assert.equal(signedOut.status,200);
 assert.ok(signedOut.headers.getSetCookie().some(value=>value.startsWith("startfund-profile=;")&&value.includes("Max-Age=0")));
 assert.equal(await readAccount(firstHeaders),null);
 assert.equal(mailFetch.mock.callCount(),0);
});

test("open mode does not require a code, invite mode does, and a link cannot be replayed",async()=>{
 const email="open-founder@example.test";
 const store=await db();
 assert.equal(await issueAccountLink({email,next:"//example.test"},new Headers()),"accepted");
 const link=takeCapturedAccountLink(email);
 assert.ok(link);
 process.env.REGISTRATION_MODE="invite";
 try{
  assert.equal(await issueAccountLink({email:"blocked@example.test"},new Headers()),"accepted");
  assert.equal(takeCapturedAccountLink("blocked@example.test"),undefined);
  const preview=await confirmRoute(new Request(link));
  assert.equal(preview.status,200);
  assert.match(await preview.text(),/Confirm sign-in/);
  assert.deepEqual(preview.headers.getSetCookie(),[]);
  assert.deepEqual(await store.all("SELECT id FROM auth_user WHERE email=?",email),[]);
  assert.equal((await submitLink(link,{origin:"https://outside.test"})).status,403);
  const founder=await issueAccountLink({email:"founder@example.test"},new Headers());
  assert.equal(founder,"accepted");
  const existing=await verify("founder@example.test");
  assert.ok(cookie(existing));
  const response=await submitLink(link,{cookie:cookie(existing)+"; startfund-profile=old-profile"});
  assert.equal(response.headers.get("location"),"/app");
  assert.ok(cookie(response));
  assert.ok(response.headers.getSetCookie().some(value=>value.startsWith("startfund-profile=;")&&value.includes("Max-Age=0")));
  const replayed=await submitLink(link);
  assert.equal(cookie(replayed),undefined);
  assert.equal(new URL(replayed.headers.get("location")!,origin).pathname,"/login");
  assert.deepEqual(await store.all("SELECT 1 FROM account_starter_credits c JOIN auth_user u ON u.id=c.user_id WHERE u.email=?",email),[]);
 }finally{delete process.env.REGISTRATION_MODE;}
});

test("two verified emails racing to redeem one code cannot both register or receive credits",async()=>{
 const invite=await createBetaInvite();
 const emails=["race-a@example.test","race-b@example.test"];
 process.env.STARTER_CREDITS="3";
 try{
  for(const email of emails)assert.equal(await issueAccountLink({email,code:invite.code},new Headers()),"accepted");
  const results=await Promise.all(emails.map(verify));
  assert.equal(results.filter(cookie).length,1);
  const rows=await (await db()).all(`SELECT granted,remaining FROM account_starter_credits c
   JOIN auth_user u ON u.id=c.user_id WHERE u.email IN (?,?)`,...emails);
  assert.deepEqual(rows.map(row=>({...row})),[{granted:3,remaining:3}]);
 }finally{delete process.env.STARTER_CREDITS;}
});

test("account scans survive logout and follow the account, not the legacy profile cookie",async()=>{
 const email="founder@example.test",legacyId=randomUUID(),legacyScanId=randomUUID();
 await issueAccountLink({email},new Headers());
 const signedIn=cookie(await verify(email));
 assert.ok(signedIn);
 const user=await readAccount(new Headers({cookie:signedIn}));
 assert.ok(user);
 const accountId="account:"+user.id;
 const profile={...demo,name:"Private account company"},radar={matches:[],warnings:[],scannedAt:new Date().toISOString()};
 await save(legacyId,demo,{...radar,scanId:legacyScanId});
 await completedRadar(profile,accountId,async()=>radar);
 const headers={origin,cookie:signedIn+"; startfund-profile="+legacyId,"content-type":"application/json"};
 const scan=await scanRoute(new Request(origin+"/api/radar",{method:"POST",headers,body:JSON.stringify(profile)}));
 assert.equal(scan.status,200);
 assert.ok(!scan.headers.getSetCookie().some(value=>value.startsWith("startfund-profile=")));
 const {scanId}=await scan.json();
 assert.equal((await saved(legacyId))?.digest?.scanId,legacyScanId);
 assert.equal((await logoutRoute(new Request(origin+"/api/auth/logout",{method:"POST",headers}))).status,200);
 await issueAccountLink({email},new Headers());
 const fresh=cookie(await verify(email));
 assert.ok(fresh);
 assert.equal(await readRadarProfileId(new Headers({cookie:fresh})),accountId);
 assert.equal((await saved(accountId))?.profile.name,profile.name);
 const publish=(cookie:string,scanId:string)=>shareRoute(new Request(origin+"/api/share",{
  method:"POST",headers:{origin,cookie,"content-type":"application/json"},body:JSON.stringify({scanId}),
 }));
 assert.equal((await publish(fresh,scanId)).status,201);
 assert.equal((await publish(fresh+"; startfund-profile="+legacyId,legacyScanId)).status,409);
 assert.equal((await publish("startfund-profile="+accountId,scanId)).status,404);
 const second=await scanRoute(new Request(origin+"/api/radar",{method:"POST",headers:{origin,cookie:fresh,"content-type":"application/json"},body:JSON.stringify(profile)}));
 assert.equal(second.status,403);
 assert.equal((await second.json()).pricing,"/pricing");
 const anonymous=await scanRoute(new Request(origin+"/api/radar",{method:"POST",headers:{origin,"content-type":"application/json"},body:JSON.stringify(profile)}));
 assert.equal(anonymous.status,401);
});
