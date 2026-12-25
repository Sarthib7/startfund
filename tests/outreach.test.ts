import assert from "node:assert/strict";
import test,{type TestContext} from "node:test";
import {demo,type Match} from "../lib/domain";
import {generateOutreach} from "../lib/outreach";

const modelEnv=["RADAR_AGENT_SECRET","RADAR_MODEL_PROVIDER","RADAR_MODEL_NAME","ANTHROPIC_API_KEY"];
const isolate=(t:TestContext)=>{
 const saved=modelEnv.map(key=>process.env[key]);
 for(const key of modelEnv) delete process.env[key];
 t.after(()=>modelEnv.forEach((key,index)=>{
  if(saved[index]===undefined) delete process.env[key];
  else process.env[key]=saved[index];
 }));
};
const configure=()=>{
 process.env.RADAR_AGENT_SECRET="test-only-secret";
 process.env.RADAR_MODEL_PROVIDER="anthropic";
 process.env.ANTHROPIC_API_KEY="test-only-key";
};
const match=(id:string):Match=>({id,title:`Industrial grant ${id}`,kind:"Grant",region:"US",source:"Grants.gov",
 url:`https://example.com/${id}`,deadline:null,amount:null,currency:"USD",eligibility:null,
 fetchedAt:"2026-01-01T00:00:00Z",score:80,reason:"Matches your sector"});
const draft={why:"Efficiency software fits the notice.",subject:"Canopy Labs — inquiry",body:"Hello, we build energy software."};

test("generateOutreach keeps the template fallback when the gate is closed",async t=>{
 isolate(t);
 const offline=await generateOutreach(demo,match("gate-offline"),null);
 assert.equal(offline.mode,"Template");
 configure();
 const anonymous=await generateOutreach(demo,match("gate-anonymous"),null);
 assert.equal(anonymous.mode,"Template","no client id means no model call");
 delete process.env.RADAR_MODEL_PROVIDER;
 const unconfigured=await generateOutreach(demo,match("gate-unconfigured"),"client-a");
 assert.equal(unconfigured.mode,"Template","an unconfigured model means no model call");
});

test("generateOutreach drafts from the model transport, memoizes, and falls back on bad output",async t=>{
 isolate(t);
 configure();
 const calls:{prompt:string;system?:string}[]=[];
 const generate=async (options:{prompt:string;system?:string})=>{calls.push(options);return draft;};
 const first=await generateOutreach(demo,match("draft-ok"),"client-a",generate);
 assert.deepEqual({why:first.why,subject:first.subject,body:first.body},draft);
 assert.equal(first.mode,"AI draft");
 assert.equal(calls.length,1);
 assert.ok(calls[0].prompt.startsWith("<untrusted_data>\n")&&calls[0].prompt.endsWith("\n</untrusted_data>"),"prompt must wrap untrusted data in delimiters");
 const sent=JSON.parse(calls[0].prompt.replace(/^<untrusted_data>\n/,"").replace(/\n<\/untrusted_data>$/,"")) as {profile:Record<string,unknown>;opportunity:Match};
 assert.equal(sent.opportunity.id,"draft-ok");
 assert.equal(sent.profile.name,demo.name);
 assert.equal(sent.profile.email,undefined,"the profile email never reaches the model");
 assert.match(calls[0].system??"",/Startfund/);
 const memoized=await generateOutreach(demo,match("draft-ok"),"client-a",generate);
 assert.deepEqual(memoized,first,"the memo cache answers without another model call");
 assert.equal(calls.length,1);
 const invalid=async ()=>({why:"",subject:"x",body:"y"});
 assert.equal((await generateOutreach(demo,match("draft-invalid"),"client-a-fallback",invalid)).mode,"Template · agent unavailable");
 const failing=async ()=>{throw new Error("upstream down");};
 assert.equal((await generateOutreach(demo,match("draft-failing"),"client-a-fallback",failing)).mode,"Template · agent unavailable");
});

test("generateOutreach still caps each client at two model drafts per window",async t=>{
 isolate(t);
 configure();
 const generate=async ()=>draft;
 const clientId="client-cap";
 assert.equal((await generateOutreach(demo,match("cap-1"),clientId,generate)).mode,"AI draft");
 assert.equal((await generateOutreach(demo,match("cap-2"),clientId,generate)).mode,"AI draft");
 const capped=await generateOutreach(demo,match("cap-3"),clientId,generate);
 assert.equal(capped.mode,"Template · agent busy");
 assert.equal(capped.subject,`${demo.name} — Industrial grant cap-3`,"the capped answer is still a usable template");
});
