// Daily runner for funder pages that need JavaScript, in two phases that never share a process:
//   render <artifact> <state>  container browser, no secrets, writes validated rows to a file
//   ingest <artifact>          no browser, checks the file again and writes evidence_observations
// Setting RENDER_ENGINE picks the browser; .github/workflows/render-sources.yml schedules both.
import {execFile,spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {existsSync,readFileSync,statSync,writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {z} from "zod";
import {type LinkRenderArtifact,parseLinkTargetList} from "../lib/link-render-targets";
import {CrawlDenied,publicCrawler,refused,retryAt} from "../lib/public-crawler";
import {quoteFound} from "../lib/quote-match";
import {ingestRender,renderTargets,type RenderArtifact,type RenderTarget} from "../lib/render-targets";
import {recordScheduledJobRun} from "../lib/job-health";
import {reader,SourceHttpError,userAgent} from "../lib/transport";

const maxBytes=8*1024*1024, hour=3600000, pauseMs=5000;
type Page={status:number|null;url:string;html:string};
type Engine={image:string;flags?:string[];command:(url:string,ready:string,agent:string)=>string[];read:(output:string,url:string)=>Page};
const pageSchema=z.object({status:z.number(),url:z.string(),html:z.string()});
// An engine is only a command that turns a URL into HTML. Trial of 2026-12-27 in issue #238.
export const engines={
 chromium:{image:"mcr.microsoft.com/playwright@sha256:6e51ecafc37cbc4a35e851b5610767561f89e7f0de7d2e91032b74a24f854199", // v1.66.1-noble
  flags:["--user","1001","-e","HOME=/tmp","--entrypoint","node"],
  command:(url,ready,agent)=>["-e",readFileSync(new URL("./render-chromium.cjs",import.meta.url),"utf8"),url,agent,ready],
  read:output=>pageSchema.parse(JSON.parse(output))},
 blood:{image:"ghcr.io/context-dot-dev/blood-browser@sha256:85716712a527fbb77d5c55e4316731a6ffdd44cf297d7f4cbcaa6be8b9660650", // 0.1.9
  command:(url,ready,agent)=>["html",url,"--json","--timeout","45000","--wait-for",ready,"--user-agent",agent],
  read:output=>{const {content,...page}=JSON.parse(output);return pageSchema.parse({...page,html:content});}},
 // Never reports the HTTP status, so only our own request before the render can see a block. It also
 // always sends "Google Chrome" client hints next to our user agent.
 obscura:{image:"h4ckf0r0day/obscura@sha256:75d13c945fd13596575cc26ac256944650834d7dea343a1a0b4f94d2098afe0d", // 0.2.9
  command:(url,ready,agent)=>["fetch",url,"--quiet","--timeout","45","--selector",ready,"--user-agent",agent],
  read:(html,url)=>({status:null,url,html})},
} satisfies Record<string,Engine>;
export type EngineName=keyof typeof engines;

export function capture(command:string,args:string[],options:{limit?:number;timeout?:number;stop?:()=>void}={}){
 const {limit=maxBytes,timeout=75000,stop}=options;
 return new Promise<string>((resolve,reject)=>{
  const child=spawn(command,args,{stdio:["ignore","pipe","ignore"]}), chunks:Buffer[]=[];
  let size=0,failure:Error|undefined;
  const fail=(message:string)=>{if(!failure){failure=new Error(message);stop?.();child.kill("SIGKILL");}};
  const timer=setTimeout(()=>fail("Engine timed out"),timeout);
  child.stdout.on("data",(chunk:Buffer)=>{if((size+=chunk.length)>limit)fail("Engine output exceeded size limit");else chunks.push(chunk);});
  child.on("error",()=>{clearTimeout(timer);reject(new Error("Engine could not start"));});
  child.on("close",code=>{
   clearTimeout(timer);
   if(failure||code)reject(failure??new Error("Engine exited with "+code));
   else resolve(Buffer.concat(chunks).toString("utf8"));
  });
 });
}
const locked=["--rm","--pull","never","--read-only","--tmpfs","/tmp","--cap-drop","ALL","--security-opt","no-new-privileges",
 "--pids-limit","256","--memory","1536m","--cpus","1"];
export async function runEngine(name:EngineName,url:string,ready:string):Promise<Page>{
 const engine:Engine=engines[name], container="startfund-render-"+randomUUID();
 const output=await capture("docker",["run",...locked,"--name",container,...engine.flags??[],engine.image,
  ...engine.command(url,ready,userAgent(process.env.RADAR_SOURCE_CONTACT))],{stop:()=>execFile("docker",["kill",container],()=>{})});
 // Parser messages quote the page, and page text must not reach a CI log.
 try{return engine.read(output,url);}catch{throw new Error("Engine returned invalid output");}
}

class Blocked extends Error{}
const challenge=/<title>\s*(?:Just a moment|Attention Required|Access denied)|cf-chl-|px-captcha|captcha-delivery\.com|_Incapsula_Resource/i;
// `state` maps a page to the earliest time it may be read again. Sorting by it gives oldest first;
// a page that refused us rests for a week, or longer when Retry-After says so.
export async function renderPages(options:{engine:EngineName;state?:Record<string,number>;cap?:number;targets?:readonly RenderTarget[];
 run?:typeof runEngine;fetch?:typeof fetch;now?:()=>number;wait?:(ms:number)=>Promise<void>}){
 const {engine,cap=5,targets=renderTargets,run=runEngine,now=Date.now,wait=ms=>new Promise<void>(done=>setTimeout(done,ms))}=options;
 const state={...options.state}, contact=process.env.RADAR_SOURCE_CONTACT, stopped=new Set<string>();
 const artifact:RenderArtifact={version:1,engine,pages:[],errors:[]};
 const due=targets.filter(({url})=>(state[url]??0)<=now()).sort((a,b)=>(state[a.url]??0)-(state[b.url]??0)).slice(0,cap);
 for(const [index,{url,ready,min,parse}] of due.entries()){
  const {origin}=new URL(url);
  if(stopped.has(origin))continue;
  if(index)await wait(pauseMs);
  state[url]=now()+20*hour;
  try{
   // robots.txt and one plain request come first: a site that refuses those never sees the browser.
   const read=publicCrawler(reader({contact,maxBytes,fetch:options.fetch}),{origin,contact,now,wait,fetchRobots:options.fetch,requestBudget:2});
   if(challenge.test(String(await read(url,{headers:{accept:"text/html"}}))))throw new Blocked("Challenge page");
   await wait(pauseMs);
   const page=await run(engine,url,ready);
   if(page.status!==null&&page.status!==200)throw new SourceHttpError(page.status,null);
   if(URL.parse(page.url)?.origin!==origin)throw new Error("Page left its origin");
   if(challenge.test(page.html))throw new Blocked("Challenge page");
   const rows=parse(page.html);
   if(rows.length<min)throw new Error(`Found ${rows.length} rows, expected at least ${min}`);
   artifact.pages.push({url,fetchedAt:new Date(now()).toISOString(),rows});
  }catch(error){
   if(error instanceof Blocked||refused(error)){
    stopped.add(origin);
    state[url]=Math.max(now()+7*24*hour,error instanceof SourceHttpError?retryAt(error.retryAfter,now()):0);
   }
   artifact.errors.push({url,error:(error instanceof Error?error.message:"Render failed").slice(0,300)});
  }
 }
 return {artifact,state};
}

// Link checks marked needs_browser take the same guard path: robots.txt and one plain request come
// first, so a site that refuses robots or fails outright is dropped without starting a browser. A
// plain 403 or a plain 200 challenge page still falls through to the browser, whose result then gets
// the same origin, challenge, size and 200 checks. Only a verified non-challenge 200 enters a check
// entry; anything else is an error for the next job to ignore.
export async function renderLinkPages(options:{engine:EngineName;targets?:unknown;state?:Record<string,number>;cap?:number;
 run?:typeof runEngine;fetch?:typeof fetch;now?:()=>number;wait?:(ms:number)=>Promise<void>}){
 const {engine,cap=5,run=runEngine,now=Date.now,wait=ms=>new Promise<void>(done=>setTimeout(done,ms))}=options;
 const list=parseLinkTargetList(options.targets);
 const state={...options.state}, contact=process.env.RADAR_SOURCE_CONTACT, stopped=new Set<string>();
 const artifact:LinkRenderArtifact={version:1,kind:"link-checks",engine,checks:[],errors:[]};
 const due=list.targets.filter(({url})=>(state[url]??0)<=now()).sort((a,b)=>(state[a.url]??0)-(state[b.url]??0)).slice(0,cap);
 for(const [index,{url,quote}] of due.entries()){
  const {origin}=new URL(url);
  if(stopped.has(origin))continue;
  if(index)await wait(pauseMs);
  state[url]=now()+20*hour;
  try{
   // robots.txt answers of 401, 403 or 429 end the check before a browser starts, whatever the body.
   const robotsFetcher:typeof fetch=async(input,init)=>{
    const response=await (options.fetch??fetch)(input,init);
    if(response.status===401||response.status===403||response.status===429){
     await response.body?.cancel();
     throw new CrawlDenied("robots.txt refused");
    }
    return response;
   };
   const read=publicCrawler(reader({contact,maxBytes,fetch:options.fetch}),{origin,contact,now,wait,fetchRobots:robotsFetcher,requestBudget:2});
   try{
    const plain=String(await read(url,{headers:{accept:"text/html"}}));
    if(challenge.test(plain))throw new Blocked("Challenge page");
   }catch(error){
    // A robots denial or a plain request that failed any other way stops the check here; a plain
    // 403 or a challenge page only means the plain read is useless, so the browser tries instead.
    if(error instanceof CrawlDenied)throw error;
    if(!(error instanceof Blocked)&&!(error instanceof SourceHttpError&&error.status===403))throw error;
   }
   await wait(pauseMs);
   const page=await run(engine,url,"body");
   if(page.status!==null&&page.status!==200)throw new SourceHttpError(page.status,null);
   if(URL.parse(page.url)?.origin!==origin)throw new Error("Page left its origin");
   if(Buffer.byteLength(page.html,"utf8")>maxBytes)throw new Error("Engine output exceeded size limit");
   if(challenge.test(page.html))throw new Blocked("Challenge page");
   const quoteState=quote?(quoteFound(page.html,quote)?"found":"missing"):null;
   artifact.checks.push({url,fetchedAt:new Date(now()).toISOString(),status:200,quoteState});
  }catch(error){
   if(error instanceof Blocked||refused(error)){
    stopped.add(origin);
    state[url]=Math.max(now()+7*24*hour,error instanceof SourceHttpError?retryAt(error.retryAfter,now()):0);
   }
   artifact.errors.push({url,error:(error instanceof Error?error.message:"Render failed").slice(0,300)});
  }
 }
 return {artifact,state};
}

function readState(path:string){
 if(!existsSync(path))return {};
 try{return z.record(z.string(),z.number()).parse(JSON.parse(readFileSync(path,"utf8")));}
 catch{console.warn("Ignoring unreadable render state");return {};}
}
function refusesDatabaseSecrets(){
 if(process.env.TURSO_AUTH_TOKEN||process.env.TURSO_DATABASE_URL){
  console.error("Refusing to run a browser next to database secrets");
  return true;
 }
 return false;
}
// Exit codes: 0 success, 1 nothing read or bad artifact, 2 bad usage.
export async function main([job,first,second,third]:string[]):Promise<number>{
 if(job==="render"&&first&&second){
  if(refusesDatabaseSecrets())return 2;
  const engine=process.env.RENDER_ENGINE||"chromium", cap=Number(process.env.RENDER_PAGE_CAP||5);
  if(!Object.hasOwn(engines,engine)||!Number.isInteger(cap)||cap<1||cap>20){console.error("Invalid RENDER_ENGINE or RENDER_PAGE_CAP");return 2;}
  await capture("docker",["pull","-q",engines[engine as EngineName].image],{timeout:600000});
  const {artifact,state}=await renderPages({engine:engine as EngineName,cap,state:readState(second)});
  writeFileSync(first,JSON.stringify(artifact));
  writeFileSync(second,JSON.stringify(state));
  for(const page of artifact.pages)console.log(`${engine} ${page.url}: ${page.rows.length} rows`);
  for(const {url,error} of artifact.errors)console.warn(`${engine} ${url}: ${error}`);
  return artifact.errors.length&&!artifact.pages.length?1:0;
 }
 if(job==="render-links"&&first&&second&&third){
  if(refusesDatabaseSecrets())return 2;
  const engine=process.env.RENDER_ENGINE||"chromium", cap=Number(process.env.RENDER_LINK_CAP||5);
  if(!Object.hasOwn(engines,engine)||!Number.isInteger(cap)||cap<1||cap>20){console.error("Invalid RENDER_ENGINE or RENDER_LINK_CAP");return 2;}
  const targets=parseLinkTargetList(JSON.parse(readFileSync(first,"utf8")));
  await capture("docker",["pull","-q",engines[engine as EngineName].image],{timeout:600000});
  const {artifact,state}=await renderLinkPages({engine:engine as EngineName,cap,state:readState(third),targets});
  writeFileSync(second,JSON.stringify(artifact));
  writeFileSync(third,JSON.stringify(state));
  for(const check of artifact.checks)console.log(`${engine} ${check.url}: ok`);
  for(const {url,error} of artifact.errors)console.warn(`${engine} ${url}: ${error}`);
  // Blocked or failed links are expected and preserve state at ingest; the artifact still carries
  // the safe result, so this job must not fail the workflow or hold up portfolio ingest.
  return 0;
 }
 if(job==="ingest"&&first){
  if(statSync(first).size>2*1024*1024)throw new Error("Render artifact exceeded size limit");
  console.log(`Checked ${await ingestRender(JSON.parse(readFileSync(first,"utf8")))} portfolio rows`);
  return 0;
 }
 if(job==="ingest-links"&&first&&second){
  if(statSync(first).size>2*1024*1024||statSync(second).size>2*1024*1024)throw new Error("Link render artifact exceeded size limit");
  const startedAt=new Date().toISOString();
  const {ingestLinkRender}=await import("../lib/link-render-ingest");
  const rows=await ingestLinkRender(JSON.parse(readFileSync(first,"utf8")),JSON.parse(readFileSync(second,"utf8")));
  console.log(`Checked ${rows} link rows`);
  await recordScheduledJobRun({job:"render-sources",startedAt,finishedAt:new Date().toISOString(),ok:true,detail:`${rows} link rows`});
  return 0;
 }
 console.error("Usage: npx tsx scripts/render-pages.ts render <artifact> <state> | render-links <targets> <artifact> <state> | ingest <artifact> | ingest-links <artifact> <targets>");
 return 2;
}

// Guarded so importing this module (tests) never runs jobs.
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{console.error(error instanceof Error?error.message:"Render job failed");process.exitCode=1;});
