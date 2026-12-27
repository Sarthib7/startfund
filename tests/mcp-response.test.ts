import assert from "node:assert/strict";
import test from "node:test";
Object.assign(process.env,{RADAR_DB_PATH:":memory:",RADAR_API_KEYS:"test-only-mcp-response-key-0001",BETTER_AUTH_URL:"https://startfund.example"});
import { POST as report } from "../app/api/report/route";
import { POST as assistant } from "../app/api/assistant/route";
import { GET as catalogGet } from "../app/api/catalog/route";
import { db } from "../lib/database";
import { shortPotential } from "../lib/mcp-response";
import type { Potential } from "../lib/potential";
import { respond } from "../scripts/mcp-protocol.mjs";

const profile={name:"Example",description:"Software for industrial energy efficiency",sector:"Climate software",stage:"Pre-seed",needs:["Grant"],companyCountry:"GB"};
const longText="Industrial energy efficiency support for small companies. ".repeat(60).trim();
const headers={authorization:"Bearer test-only-mcp-response-key-0001"};
const listing=(id:string,description:string)=>({id,title:"Industrial energy efficiency grant "+id,kind:"Grant",region:"UK",source:"UK Find a Grant",
 url:"https://example.com/"+id,deadline:"2030-01-01",amount:10000,currency:"GBP",eligibility:"UK companies",status:"Open",fetchedAt:new Date().toISOString(),description});
const seeded=(async()=>{
 const store=await db(),at=new Date().toISOString(),rows=[listing("long",longText),listing("short","Short text.")];
 await store.run("INSERT INTO sources VALUES (?,?,?)","UK Find a Grant",at,JSON.stringify(rows));
 for(const row of rows)await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",row.id,row.source,null,JSON.stringify(row));
 await store.run("INSERT INTO signals VALUES (?,?,?,?)","signal-1","UK Find a Grant",at,JSON.stringify({id:"signal-1",title:"Industrial energy grant",kind:"Newly observed",
  source:"UK Find a Grant",url:"https://example.com/long",observed:at,rights:"Open licence",topicText:"Grant "+longText,opportunityId:"long",
  deliveryDeadline:"2030-01-01",deliveryClosed:false,searchText:" industrial energy grant "}));
 return store;
})();
const route=(url:URL,init:RequestInit)=>(url.pathname==="/api/catalog"?catalogGet:url.pathname==="/api/report"?report:assistant)(new Request(url,init));
async function tool(name:string,args:object){
 await seeded;
 const reply=await respond({jsonrpc:"2.0",id:1,method:"tools/call",params:{name,arguments:args}},
  {url:"https://startfund.example",apiKey:"test-only-mcp-response-key-0001",fetchImpl:route});
 const {text}=reply.result.content[0];
 return reply.result.isError?{error:text}:JSON.parse(text);
}
test.beforeEach(t=>{(t as unknown as test.TestContext).mock.method(globalThis,"fetch",()=>{throw new Error("Offline test");});});

test("search_funding shortens long descriptions and drops delivery fields; other callers get the full rows",async()=>{
 const full=await (await catalogGet(new Request("https://startfund.example/api/catalog?q=industrial",{headers}))).json();
 const short=await tool("search_funding",{q:"industrial"});
 const row=(data:typeof full,id:string)=>data.opportunities.find((entry:{id:string})=>entry.id===id);
 assert.equal(row(full,"long").description,longText);
 assert.equal(full.signals[0].deliveryDeadline,"2030-01-01");
 assert.ok(row(short,"long").description.length<=401);
 assert.ok(longText.startsWith(row(short,"long").description.slice(0,-1))&&row(short,"long").description.endsWith("…"));
 assert.deepEqual({...row(short,"long"),description:longText},row(full,"long"),"every other field is unchanged");
 assert.deepEqual(row(short,"short"),row(full,"short"));
 const {topicText,deliveryDeadline,deliveryClosed,...signal}=full.signals[0];
 assert.ok(topicText&&deliveryDeadline&&deliveryClosed===false);
 assert.deepEqual(short.signals,[signal]);
});

test("recommend shortens long descriptions for MCP callers only",async()=>{
 await seeded;
 const full=await (await assistant(new Request("https://startfund.example/api/assistant",{method:"POST",
  headers:{...headers,"content-type":"application/json"},body:JSON.stringify({action:"recommend",profile})}))).json();
 const short=await tool("recommend",{profile});
 assert.equal(full.matches.find((row:{id:string})=>row.id==="long").description,longText);
 const row=short.matches.find((entry:{id:string})=>entry.id==="long");
 assert.ok(row.description.length<=401&&row.url&&row.amount===10000);
 assert.deepEqual(short.projectCheck.coverage,full.projectCheck.coverage);
 assert.equal(short.matches.length,full.matches.length);
 assert.deepEqual(short.potential,full.potential);
 assert.deepEqual(short.potential.main,{currency:"GBP",total:20_000});
 assert.match(short.potential.summary,/^Example could apply for up to £20,000/);
 const {report}=await tool("funding_report",{profile,format:"json"});
 assert.deepEqual(report.potential,short.potential,"both tools give the same number");
});

test("draft_outreach accepts a catalog id the profile did not match, and says what to do with an unknown one",async()=>{
 const store=await seeded,at=new Date().toISOString();
 const rows=Array.from({length:40},(_,i)=>({...listing("us-"+i,"Museum archives."),title:"Museum archives "+i,region:"US",source:"Grants.gov",eligibility:"Museums"}));
 await store.run("INSERT INTO sources VALUES (?,?,?)","Grants.gov",at,JSON.stringify(rows));
 for(const row of rows)await store.run("INSERT INTO opportunities VALUES (?,?,?,?)",row.id,row.source,null,JSON.stringify(row));
 const {opportunities}=await tool("search_funding",{q:"museum archives 39"}),{matches}=await tool("recommend",{profile});
 const id=opportunities[0].id;
 assert.equal(id,"us-39");
 assert.ok(!matches.some((row:{id:string})=>row.id===id));
 assert.match((await tool("draft_outreach",{profile,id})).subject,/Museum archives 39/);
 assert.match((await tool("draft_outreach",{profile,id:"missing"})).error,/Call recommend/);
});

test("validation errors name the field to fix without echoing its value",async()=>{
 const bad={...profile,description:"x".repeat(401),sector:""};
 for(const [name,args] of [["recommend",{profile:bad}],["funding_report",{profile:bad}]] as const){
  const {error}=await tool(name,args);
  assert.match(error,/profile\.description: .*400/);
  assert.match(error,/profile\.sector: /);
  assert.ok(!error.includes("xxx"));
 }
 assert.match((await tool("search_funding",{source:"Nowhere"})).error,/source: Unknown source.*Grants\.gov/);
 const browser=await assistant(new Request("https://startfund.example/api/assistant",{method:"POST",
  headers:{...headers,"content-type":"application/json"},body:JSON.stringify({action:"recommend",profile:bad})}));
 assert.deepEqual(await browser.json(),{error:"Check the company or profile details."});
});

test("the report route returns one format when asked and both by default",async()=>{
 await seeded;
 const send=async(format?:string)=>(await report(new Request("https://startfund.example/api/report",{method:"POST",
  headers:{...headers,"content-type":"application/json"},body:JSON.stringify({profile,...(format?{format}:{})})}))).json();
 assert.deepEqual(Object.keys(await send()),["report","markdown"]);
 assert.deepEqual(Object.keys(await send("json")),["report"]);
 const {markdown,...rest}=await send("markdown");
 assert.deepEqual(rest,{});
 assert.match(markdown,/https:\/\/example\.com\//);
 assert.deepEqual(Object.keys(await tool("funding_report",{profile,format:"json"})),["report"]);
});

test("MCP callers get the first amounts that were left out and the full count",()=>{
 const items=Array.from({length:9},(_,i)=>({id:String(i)})),short=shortPotential({notCounted:{count:9,items}} as unknown as Potential);
 assert.equal(short.notCounted.items.length,5);
 assert.equal(short.notCounted.count,9);
});
