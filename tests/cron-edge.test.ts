import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { NextRequest } from "next/server";
import proxy from "../proxy";

const root=resolve(fileURLToPath(new URL("..",import.meta.url)));
const origin="https://startfund.ironvale.llc";
function readCronPaths():string[]{
 const raw:unknown=JSON.parse(readFileSync(resolve(root,"vercel.json"),"utf8"));
 if(typeof raw!=="object"||raw===null)throw new Error("vercel.json must parse to an object");
 if(!("crons" in raw))throw new Error("vercel.json must define a crons array");
 if(!Array.isArray(raw.crons))throw new Error("vercel.json must define a crons array");
 return raw.crons.map((cron,index)=>{
  if(typeof cron!=="object"||cron===null)throw new Error(`vercel.json crons[${index}] must be an object`);
  if(!("path" in cron))throw new Error(`vercel.json crons[${index}].path must be a string`);
  if(typeof cron.path!=="string")throw new Error(`vercel.json crons[${index}].path must be a string`);
  return cron.path;
 });
}

const cronPaths=readCronPaths();

type RouteModule={GET:(request:Request)=>Promise<Response>|Response};

async function cronRoute(path:string):Promise<RouteModule>{
 const file=resolve(root,"app",path.slice(1),"route.ts");
 assert.equal(existsSync(file),true,`${path} must map to an app route file`);
 // The route path is data-driven from vercel.json, so static imports cannot work here;
 // this test intentionally checks the module loading boundary for every cron route.
 const mod=await import(pathToFileURL(file).href) as RouteModule;
 assert.equal(typeof mod.GET,"function",`${path} must export GET`);
 return mod;
}

function useCronEnv(t:test.TestContext,secret:string|undefined){
 const saved=new Map<string,string|undefined>();
 for(const key of Object.keys(process.env)){
  if(key.startsWith("RESEND_")||key==="RADAR_EMAIL_FROM"||key==="CRON_SECRET"||key==="RADAR_DB_PATH")saved.set(key,process.env[key]);
  if(key.startsWith("RESEND_"))delete process.env[key];
 }
 delete process.env.RADAR_EMAIL_FROM;
 delete process.env.CRON_SECRET;
 process.env.RADAR_DB_PATH=":memory:";
 if(secret!==undefined)process.env.CRON_SECRET=secret;
 t.after(()=>{
  for(const key of Object.keys(process.env)){
   if(key.startsWith("RESEND_")||key==="RADAR_EMAIL_FROM"||key==="CRON_SECRET"||key==="RADAR_DB_PATH")delete process.env[key];
  }
  for(const [key,value] of saved)if(value!==undefined)process.env[key]=value;
 });
}

test("every Vercel cron path maps to an app route exporting GET",async()=>{
 assert.ok(cronPaths.length>0,"vercel.json must define crons");
 for(const path of cronPaths)await cronRoute(path);
});

test("cron paths reject requests without Authorization at the edge and in the route",async(t)=>{
 useCronEnv(t,"test-cron-secret");
 for(const path of cronPaths){
  const edge=await proxy(new NextRequest(`${origin}${path}`));
  assert.equal(edge.status,401,`${path} without auth must be refused at the edge`);
  assert.equal(edge.headers.get("x-middleware-next"),null,`${path} must not reach the route without auth`);
  assert.deepEqual(await edge.json(),{error:"Authentication required."});
  const {GET}=await cronRoute(path);
  const direct=await GET(new Request(`${origin}${path}`));
  assert.equal(direct.status,401,`${path} route must refuse a direct call without auth`);
 }
});

test("a bogus Authorization header passes the edge but is rejected by each cron route",async(t)=>{
 useCronEnv(t,"test-cron-secret");
 for(const path of cronPaths){
  const edge=await proxy(new NextRequest(`${origin}${path}`,{headers:{authorization:"Bearer bogus-token"}}));
  assert.equal(edge.status,200,`${path} presence-only edge check passes`);
  assert.equal(edge.headers.get("x-middleware-next"),"1",`${path} must reach its route for route-level auth`);
  assert.equal(edge.headers.get("location"),null);
  const {GET}=await cronRoute(path);
  const route=await GET(new Request(`${origin}${path}`,{headers:{authorization:"Bearer bogus-token"}}));
  assert.equal(route.status,401,`${path} route must validate the secret, not just its presence`);
 }
});

test("premium delivery rejects an Authorization header when CRON_SECRET is unset",async(t)=>{
 useCronEnv(t,undefined);
 const {GET}=await cronRoute("/api/cron/premium-delivery");
 const response=await GET(new Request(`${origin}/api/cron/premium-delivery`,{headers:{authorization:"Bearer test-cron-secret"}}));
 assert.equal(response.status,401);
 const undefinedToken=await GET(new Request(`${origin}/api/cron/premium-delivery`,{headers:{authorization:"Bearer undefined"}}));
 assert.equal(undefinedToken.status,401,"a header literally equal to the unset secret must be refused");
});

test("valid CRON_SECRET passes the edge and reaches premium delivery as unconfigured 503",async(t)=>{
 useCronEnv(t,"test-cron-secret");
 const edge=await proxy(new NextRequest(`${origin}/api/cron/premium-delivery`,{headers:{authorization:"Bearer test-cron-secret"}}));
 assert.equal(edge.status,200);
 assert.equal(edge.headers.get("x-middleware-next"),"1");
 const {GET}=await cronRoute("/api/cron/premium-delivery");
 const response=await GET(new Request(`${origin}/api/cron/premium-delivery`,{headers:{authorization:"Bearer test-cron-secret"}}));
 assert.equal(response.status,503,"unconfigured premium delivery must report 503");
});
