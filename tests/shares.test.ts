import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { POST as share } from "../app/api/share/route";
import { POST as scan } from "../app/api/radar/route";
import { signedProfileId } from "../lib/accounts";
import { createShare, getShare } from "../lib/shares";
import { completedRadar, save, saved } from "../lib/store";
import { usageIdentity } from "../lib/usage";
import { demo, type Match } from "../lib/domain";
import { projectCheck } from "../lib/project-check";
import { trackRecord } from "../lib/track-record";

process.env.RADAR_DB_PATH=":memory:";
const profileCookie=(id:string)=>`startfund-profile=${signedProfileId(id)!}`;

test("stored public snapshot includes only explicit public fields and safe links",async()=>{
 const profile={...demo,email:"private@example.com",description:"Private notes",developerSubdivisions:["DE-BE"]};
 const match:Match={id:"a",title:"Seed fund",kind:"Grant",region:"Global",source:"Official source",
  url:"https://example.org/grant",deadline:null,amount:null,currency:"USD",eligibility:"Private-ish text",
  fetchedAt:"2026-11-25",score:75,reason:"Private inference"};
 const id=await createShare(profile,{matches:[match,{...match,url:"javascript:alert(1)"}],warnings:["Private warning"],scannedAt:"2026-11-25"});
 assert.match(id,/^[\w-]{32}$/);
 assert.deepEqual(await getShare(id),{
  company:{name:profile.name,sector:profile.sector,region:profile.region,stage:profile.stage},
  matches:[{title:match.title,kind:match.kind,source:match.source,url:match.url,score:match.score,trackRecord:trackRecord([])}],
  scannedAt:"2026-11-25",
  matchCount:2,topScore:75,
 });
 assert.equal(await getShare("not-a-link"),null);
});

test("sharing requires the displayed scan ID to match the visitor's saved result",async()=>{
 const profileId=randomUUID(),otherProfileId=randomUUID(),oldScanId=randomUUID(),scanId=randomUUID();
 const radar={matches:[],warnings:[],scannedAt:"2026-11-25T12:00:00Z",scanId};
 await save(profileId,demo,radar);
 await save(otherProfileId,{...demo,name:"Other company"},{...radar,scanId:oldScanId});
 const publish=(id:string,scanId:string)=>share(new Request("https://example.org/api/share",{method:"POST",
  headers:{"content-type":"application/json",cookie:profileCookie(id)},body:JSON.stringify({scanId})}));
 assert.equal((await publish(profileId,oldScanId)).status,409);
 assert.equal((await publish(otherProfileId,scanId)).status,409);
 const response=await publish(profileId,scanId);
 assert.equal(response.status,201);
 const snapshot=await getShare((await response.json()).path.split("/").at(-1));
 assert.equal(snapshot?.company.name,demo.name);
});

test("loading an older saved scan backfills a stable, shareable ID",async t=>{
 const now=Date.now()+120_000;
 t.mock.method(Date,"now",()=>now);
 const profileId=randomUUID();
 await save(profileId,demo,{matches:[],warnings:[],scannedAt:"2026-11-25T12:00:00Z"});
 const records=await Promise.all([saved(profileId),saved(profileId)]);
 const scanId=records[0]?.digest?.scanId;
 assert.ok(scanId);
 assert.equal(records[1]?.digest?.scanId,scanId);
 const response=await share(new Request("https://example.org/api/share",{method:"POST",
  headers:{"content-type":"application/json",cookie:profileCookie(profileId)},body:JSON.stringify({scanId})}));
 assert.equal(response.status,201);
});

test("a Free owner cannot publish locked project matches or their quotes",async t=>{
 t.mock.method(Date,"now",()=>Date.parse("2030-01-01T00:00:00Z"));
 const profileId=randomUUID(),scanId=randomUUID(),scannedAt="2026-11-25T12:00:00Z";
 const now=Date.parse(scannedAt),profile={...demo,companyCountry:"US"};
 const rows=Array.from({length:3},(_,index)=>({id:`project-grant-${index}`,kind:"Grant" as const,
  title:"Climate tech grants for small manufacturers",region:"US" as const,source:"Grants.gov",
  url:`https://example.org/project-grant-${index}`,deadline:null,status:"Open" as const,amount:90_000-index*10_000,
  fetchedAt:scannedAt,currency:"USD" as const,eligibility:"US small businesses may apply"}));
 const check=projectCheck(profile,rows,[],now);
 assert.equal(check.routes[0].matches.length,3);
 const oldLimit=process.env.FREE_VISIBLE_OPPORTUNITIES;
 process.env.FREE_VISIBLE_OPPORTUNITIES="1";
 t.after(()=>{if(oldLimit===undefined)delete process.env.FREE_VISIBLE_OPPORTUNITIES;else process.env.FREE_VISIBLE_OPPORTUNITIES=oldLimit;});
 await save(profileId,profile,{matches:[],warnings:[],scannedAt,scanId,projectCheck:check});
 const response=await share(new Request("https://example.org/api/share",{method:"POST",
  headers:{"content-type":"application/json",cookie:profileCookie(profileId)},body:JSON.stringify({scanId})}));
 assert.equal(response.status,201);
 const snapshot=await getShare((await response.json()).path.split("/").at(-1));
 assert.equal(snapshot?.projectCheck?.routes[0].matches.length,1);
 assert.equal(snapshot?.projectCheck?.routes[0].ranges[0].sampleSize,1);
 assert.doesNotMatch(JSON.stringify(snapshot),/project-grant-[12]/);
});

test("track-record cards are frozen in shares and Free snapshots cap matches at the visibility limit",async t=>{
 const original=process.env.FREE_VISIBLE_OPPORTUNITIES;
 process.env.FREE_VISIBLE_OPPORTUNITIES="1";
 t.after(()=>{if(original===undefined)delete process.env.FREE_VISIBLE_OPPORTUNITIES;else process.env.FREE_VISIBLE_OPPORTUNITIES=original;});
 const record=trackRecord([]);
 const match:Match={id:"a",title:"Seed fund",kind:"Grant",region:"Global",source:"Official",
  url:"https://example.org/grant",deadline:null,amount:null,currency:"USD",eligibility:null,
  fetchedAt:"2026-11-25",score:75,reason:"Fit",trackRecord:record};
 const radar={matches:[match,{...match,id:"b"}],warnings:[],scannedAt:"2026-11-25"};
 const free=await createShare(demo,radar);
 const pro=await createShare(demo,radar,"Pro");
 const freeSnapshot=await getShare(free);
 assert.equal(freeSnapshot?.matches.length,1);
 assert.deepEqual(freeSnapshot?.matches.map(m=>m.trackRecord),[record]);
 assert.deepEqual((await getShare(pro))?.matches.map(m=>m.trackRecord),[record,record]);
});

test("a renamed company on a scan cache hit gets a distinct share ID and snapshot name",async t=>{
 const now=Date.now()+60_000;
 t.mock.method(Date,"now",()=>now);
 const origin="https://example.org";
 const identity=await usageIdentity(new Request(origin));
 assert.ok(identity?.cookie);
 const cookie=[identity.cookie.split(";")[0],profileCookie(randomUUID())].join("; ");
 const send=(path:string,body:unknown)=>new Request(origin+path,{method:"POST",
  headers:{"content-type":"application/json",cookie},body:JSON.stringify(body)});
 const before={...demo,name:"Old name"},after={...before,name:"New name"};
 const cached={matches:[],warnings:[],scannedAt:new Date(now).toISOString()};
 await completedRadar(before,identity.actor,async()=>cached);
 const first=await (await scan(send("/api/radar",before))).json();
 const second=await (await scan(send("/api/radar",after))).json();
 assert.equal(first.scannedAt,cached.scannedAt);
 assert.equal(second.scannedAt,cached.scannedAt);
 assert.notEqual(first.scanId,second.scanId);
 const result=await share(send("/api/share",{scanId:second.scanId}));
 assert.equal(result.status,201);
 const snapshot=await getShare((await result.json()).path.split("/").at(-1));
 assert.equal(snapshot?.company.name,after.name);
});
