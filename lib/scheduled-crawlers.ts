import {createHash,randomUUID} from "node:crypto";
import {db,type Statement} from "./database";
import {discoveryCandidate,discoveryLinks,discoverySources,type DiscoverySource} from "./discovery-sources";
import {evidenceObservationWrite,evidenceObservationWrites,evidenceSourceWrite} from "./evidence-ingest";
import {crawledOutcomes,outcomeSources,refreshInternationalDeployments,type OutcomeSource} from "./international-deployments";
import {runInvestorPortfolios} from "./investor-portfolios";
import {CrawlDenied,publicCrawler,refused,retryAt} from "./public-crawler";
import {researchRights,researchSources,type ResearchSource} from "./research-sources";
import {factSources,type FactSource} from "./facts";
import {sources as scanSources,type Source as ScanSource} from "./sources";
import {refreshFacts,sourceRows} from "./store";
import {syncFunders} from "./funders";
import {importAwardBatch} from "./funding-deployments";
import {runFundFilings} from "./fund-filings";
import {runPublishedFigures} from "./funder-facts";
import {rebuildFunderMoney} from "./funder-money";
import {briefGroupStatus,runFundingBriefs} from "./briefs";
import {sweepExpiredOpportunities} from "./expiry-sweep";
import {runReopenWatch} from "./reopen-watch";
import {collectSources,noteSource,safeReason,sourceEntries,sourceReason,sourceRuns,trackSource} from "./run-details";
import {runLinkChecks} from "./link-checks";
import {recordRun,type PipelineGroup,type SourceIssue} from "./pipeline-runs";
import {snapshots} from "./snapshots";
import {submitEvidenceCandidate} from "./suggestions";
import {reader,SourceHttpError,type Reader} from "./transport";

const leaseMs=120000, parserVersion="crawl-v1";
const html={headers:{accept:"text/html"}};
type Source={name:string;url:string;market:string;authoritative:boolean;rights:string};
type Work=(read:Reader,at:string,watermark:string|null,run:string)=>Promise<string|null>;
export type Runtime={fetch?:typeof fetch;now?:()=>number;wait?:(ms:number)=>Promise<void>;force?:boolean};
// Only a page we listed ourselves may raise maxBytes, and never above 5 MB.
// busyWait: ask once more after this long when another crawl of the same run holds the host.
type Limits={maxBytes?:number;keepRaw?:boolean;every?:number;refusedRest?:number;busyWait?:number};
// The daily cron starts anywhere within its hour, so a gate of a full day would skip a day whenever it starts earlier than the day before.
const dailyGateMs=20*3600000;
// Two groups read pages of Techstars; whichever starts second waits for the other.
const sharedHost:Limits={busyWait:15_000};

export function crawl(source:Source,budget:number,work:Work,runtime?:Runtime,limits?:Limits){
 return trackSource(source.name,async()=>{
  const status=await crawlOnce(source,budget,work,runtime,limits);
  if(status!=="host_busy"||!limits?.busyWait)return status;
  await (runtime?.wait??(ms=>new Promise<void>(done=>setTimeout(done,ms))))(limits.busyWait);
  return crawlOnce(source,budget,work,runtime,limits);
 },status=>status);
}
async function crawlOnce(source:Source,budget:number,work:Work,runtime:Runtime={},{maxBytes=1024*1024,keepRaw=true,every=dailyGateMs,refusedRest}:Limits={}){
 const store=await db(), now=runtime.now??Date.now;
 const started=now(), origin=new URL(source.url).origin, token=randomUUID();
 const [state]=await store.all("SELECT next_run,watermark FROM crawler_state WHERE source=?",source.name);
 if(!runtime.force&&Number(state?.next_run)>started)return "not_due";
 const held=await store.run("INSERT INTO crawler_hosts VALUES (?,?,?,0) ON CONFLICT(host) DO UPDATE SET lease_token=excluded.lease_token,lease_until=excluded.lease_until WHERE crawler_hosts.lease_until<=? AND crawler_hosts.next_request<=?",
  origin,token,started+leaseMs,started,started);
 if(!held)return "host_busy";
 let cooldown=started, result="ok";
 try{
  // Another worker may have completed this source between the due check and lease acquisition.
  const [latest]=await store.all("SELECT next_run,watermark FROM crawler_state WHERE source=?",source.name);
  if(!runtime.force&&Number(latest?.next_run)>started)return "not_due";
  const contact=process.env.RADAR_SOURCE_CONTACT, at=new Date(started).toISOString();
  const read=publicCrawler(reader({contact,fetch:runtime.fetch,maxBytes:Math.min(maxBytes,5*1024*1024),...(keepRaw&&snapshots(source.name,source.rights,at))}),{origin,contact,now,wait:runtime.wait,fetchRobots:runtime.fetch,requestBudget:budget});
  noteSource({run:token});
  const watermark=await work(read,at,typeof latest?.watermark==="string"?latest.watermark:null,token);
  await store.run("INSERT INTO crawler_state VALUES (?,?,?,?) ON CONFLICT(source) DO UPDATE SET next_run=excluded.next_run,last_success=excluded.last_success,watermark=excluded.watermark",
   source.name,started+every,started,watermark);
 }catch(error){
  const limited=error instanceof SourceHttpError&&error.status===429;
  if(limited)cooldown=retryAt(error.retryAfter,now());
  result=limited?"rate_limited":error instanceof CrawlDenied?"denied":"failed";
  noteSource({reason:safeReason(error)});
  await store.run("INSERT INTO crawler_state VALUES (?,?,NULL,NULL) ON CONFLICT(source) DO UPDATE SET next_run=excluded.next_run",
   source.name,refusedRest&&refused(error)?Math.max(cooldown,started+refusedRest):limited?cooldown:started+every);
 }finally{
  await store.run("UPDATE crawler_hosts SET lease_until=0,next_request=? WHERE host=? AND lease_token=?",
   Math.max(cooldown,now()+5000),origin,token);
 }
 return result;
}

function sourceWrite(source:Source){
 return evidenceSourceWrite(source.name,[source.market==="UK"?"GB":source.market],source.authoritative,parserVersion,source.rights);
}
function seenWrite(source:string,url:string,at:string):Statement{
 return {sql:"INSERT INTO crawl_links VALUES (?,?,?,?) ON CONFLICT(source,url) DO UPDATE SET last_seen=excluded.last_seen",args:[source,url,at,at]};
}
export async function crawlKnownSource(name:ResearchSource,runtime?:Runtime,limits?:Limits){
 const adapter=researchSources[name];
 const source={name,url:adapter.url,market:adapter.market,rights:researchRights[name],authoritative:true};
 return crawl(source,2,async(read,at,_watermark,run)=>{
  const facts=(await adapter.load(read,at)).slice(0,60);
  noteSource({found:facts.length});
  await (await db()).batch([sourceWrite(source),...evidenceObservationWrites(facts.map(({fetchedAt,...material})=>({source:name,id:material.id,url:material.url,
   observed:material.observed,fetchedAt,rights:source.rights,version:parserVersion,run,material})))]);
  return null;
 },runtime,limits);
}

export async function crawlDiscoverySource(source:DiscoverySource,runtime?:Runtime){
 return crawl(source,4,async(read,at,watermark,run)=>{
  const accept=source.format==="feed"?"application/rss+xml":source.format==="sitemap"?"application/xml":"text/html";
  const body=String(await read(source.url,{headers:{accept}}));
  const links=discoveryLinks(source,body,at);
  noteSource({found:links.length});
  const store=await db();
  const seen=new Set((await store.all("SELECT url FROM crawl_links WHERE source=?",source.name)).map(row=>String(row.url)));
  const queue=links.filter(link=>!seen.has(link.url)).slice(0,2);
 await store.batch([sourceWrite(source)]);
  for(const link of queue){
   let detail:string;
   try{detail=String(await read(link.url,html));}
   catch(error){
    if(error instanceof CrawlDenied||error instanceof SourceHttpError&&[404,410].includes(error.status)){await store.batch([seenWrite(source.name,link.url,at)]);continue;}
    throw error;
   }
   const candidate=discoveryCandidate(source,link,detail,at);
   if(!candidate){await store.batch([seenWrite(source.name,link.url,at)]);continue;}
   const id="discovery-"+createHash("sha256").update(link.url.replace(/\/$/,"")).digest("hex").slice(0,32);
   const {fetchedAt,...material}=candidate.item;
   await store.batch([evidenceObservationWrite({source:source.name,id,url:link.url,observed:material.postedAt??null,fetchedAt,
    rights:source.rights,version:parserVersion,run,material:{...material,id}}),seenWrite(source.name,link.url,at)]);
   const [observation]=await store.all("SELECT seq FROM evidence_observations WHERE source=? AND record_id=? ORDER BY seq DESC LIMIT 1",source.name,id);
   if(observation)await submitEvidenceCandidate(Number(observation.seq),candidate.autoApprove,true);
  }
  return queue.reduce<string|null>((max,link)=>!max||link.url>max?link.url:max,watermark);
 },runtime,sharedHost);
}

export async function runKnownFundingCrawlers(options:{force?:boolean} = {}){
 const names=Object.keys(researchSources) as ResearchSource[];
 const runtime:Runtime=options.force?{force:true}:{};
 return report(names,await Promise.allSettled(names.map(name=>crawlKnownSource(name,runtime))));
}
export function crawlFundingOutcomes(name:OutcomeSource,runtime?:Runtime){
 const source=outcomeSources[name];
 return crawl(source,source.budget,async(read,at,_watermark,run)=>{
  await refreshInternationalDeployments(name,read,at,run);
  return null;
 },runtime);
}
// Continuous-ingestion entrypoint for the cron route. The watermark and
// lease machinery makes repeat invocations cheap: sources before their
// next_run return "not_due" and busy hosts return "host_busy", so frequent
// scheduling spreads work instead of duplicating it.
export async function runScheduledCrawlers(options:{force?:boolean} = {}){
 const runtime:Runtime=options.force?{force:true}:{};
 const research=Object.keys(researchSources) as ResearchSource[];
 const catalog=Object.keys(scanSources) as ScanSource[];
 const facts=Object.keys(factSources) as FactSource[];
 const settled=async<T extends string>(names:readonly T[],work:(name:T)=>Promise<string|null>)=>report(names,await Promise.allSettled(names.map(work)));
 const tracked=(name:string,work:()=>Promise<string>)=>trackSource(name,work,status=>status);
 const [catalogResults,factResults,sources,outcomeResults]=await Promise.all([
  settled(catalog,async name=>tracked(name,async()=>{const result=await sourceRows(name,{force:options.force});return result.warning?"warning":result.status==="not_due"?"not_due":"ok";})),
  settled(facts,name=>tracked(name,async()=>{const result=await refreshFacts(name,{force:options.force});return result==="not_due"?"not_due":result?"warning":"ok";})),
  settled(research,name=>crawlKnownSource(name,runtime,sharedHost)),
  settled(crawledOutcomes,name=>crawlFundingOutcomes(name,runtime)),
 ]);
 return {catalog:catalogResults,facts:factResults,sources,outcomes:outcomeResults};
}

export async function runFundingOutcomes(options:{force?:boolean} = {}){
 const runtime:Runtime=options.force?{force:true}:{};
 return report(crawledOutcomes,await Promise.allSettled(crawledOutcomes.map(name=>crawlFundingOutcomes(name,runtime))));
}
export async function runFundingDiscovery(options:{force?:boolean} = {}){
 const runtime:Runtime=options.force?{force:true}:{};
 const results=await Promise.allSettled(discoverySources.map(source=>crawlDiscoverySource(source,runtime)));
 return report(discoverySources.map(source=>source.name),results);
}
// Funder-directory sync (SEC IAPD + link liveness, 72h cache) then the known-source,
// outcome and investor-portfolio crawlers. Mirrors the former Eve funder-scan schedule.
export async function runFunderScan(options:{force?:boolean} = {}){
 const runtime:Runtime=options.force?{force:true}:{};
 const funders=await trackSource("Funder directory",()=>syncFunders(undefined,{force:options.force}),result=>result.warnings.length?"warning":"ok");
 const [known,outcomes,portfolios,figures,funds]=await Promise.all([runKnownFundingCrawlers(options),runFundingOutcomes(options),runInvestorPortfolios(crawl,runtime),runPublishedFigures(),runFundFilings(crawl,runtime)]);
 return {funders,registry:{"SEC IAPD":funders.warnings.length?"warning":"ok"},known,outcomes,portfolios,figures,funds};
}
// Run the discovery feeds into the suggestion queue.
export async function runDiscoveryScan(options:{force?:boolean} = {}){
 return {discovery:await runFundingDiscovery(options)};
}
// Single entrypoint for the daily cron: main crawl + funder scan + discovery + briefs + a batch of awards, run
// concurrently. allSettled so one group failing does not abort the others; the
// watermark/host-lease machinery makes overlapping invocations cheap and idempotent.
// The money rebuild follows them, so it sees what this run stored; its failure is captured the same way.
// Every run is journalled to pipeline_runs (best-effort: recordRun swallows its own
// failures and the call is guarded, so journaling can never break the pipeline).
export type PipelineDeps={force?:boolean;crawl?:()=>Promise<unknown>;expiry?:()=>Promise<unknown>;funderScan?:()=>Promise<unknown>;discoveryScan?:()=>Promise<unknown>;briefs?:()=>Promise<unknown>;awards?:()=>Promise<unknown>;links?:()=>Promise<unknown>;reopenWatch?:()=>Promise<unknown>;money?:()=>Promise<unknown>;record?:typeof recordRun;now?:()=>number;groupLimitMs?:number};
const groupNames=["crawl","expiry","funders","discovery","briefs","awards","links","reopenWatch","money"] as const;
type TimedGroup={name:string;ms:number;entries:ReturnType<typeof sourceEntries>}&({ok:true;value:unknown}|{ok:false;error:string});
// The function is stopped after 300 s, and a stopped run would leave no journal row. So a group that isn't back by then is
// given up on: it is journalled as failed with the sources it was still waiting for, and money and the journal get their turn.
const groupLimitMs=240_000;
class GroupTimeoutError extends Error{}
function groupReason(reason:unknown){return reason instanceof GroupTimeoutError?reason.message:safeReason(reason,"kind");}
async function timedGroup(name:string,work:()=>Promise<unknown>,now:()=>number,limitMs:number):Promise<TimedGroup>{
 const started=now(),entries=sourceEntries();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{const value=await Promise.race([collectSources(entries,work),
   new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new GroupTimeoutError(`Not finished after ${Math.round(limitMs/1000)} s`)),limitMs);})]);return {name,entries,ok:true,ms:now()-started,value};}
 catch(reason){return {name,entries,ok:false,ms:now()-started,error:groupReason(reason)};}
 finally{clearTimeout(timer);}
}
// Groups catch their sources' failures and return {section:{source:status}}, so a group that
// did not throw can still hold failed sources; when it returns no such section we fall back to
// the tracked sources the group itself recorded. "warning" counts as an issue: it is how the
// catalog and fact refreshes report a failed fetch that fell back to cached rows. "skipped" is
// a deliberate no-op, not a failure.
const healthy=["ok","not_due","host_busy","skipped"];
function sourceIssues(section:string,value:unknown,entries:ReturnType<typeof sourceEntries>):SourceIssue[]{
 const reasons=new Map(entries.map(entry=>[entry.source,entry.reason]));
 const nested=Object.entries(value??{}).flatMap(([name,sources])=>sources&&typeof sources==="object"&&!Array.isArray(sources)
  ?Object.entries(sources).flatMap(([source,status])=>{const reason=reasons.get(source);
   return typeof status==="string"&&!healthy.includes(status)?[{section:name,source,status,...(reason&&{reason})}]:[];})
  :[]);
 if(nested.length)return nested;
 return entries.flatMap(entry=>{const status=entry.status;
  return typeof status==="string"&&!healthy.includes(status)?[{section,source:entry.source,status,...(entry.reason&&{reason:entry.reason})}]:[];});
}
function journalGroup({name,ms,entries,...result}:TimedGroup,changes:Awaited<ReturnType<typeof storedChanges>>):PipelineGroup{
 const sources=entries.length?{sources:sourceRuns(entries,changes)}:{};
 if(!result.ok)return {name,ok:false,ms,error:result.error,...sources};
 const issues=sourceIssues(name,result.value,entries);
 return issues.length?{name,ok:false,ms,issues,...sources}:{name,ok:true,ms,...sources};
}
// How many observations each crawl of this run added, in one query for all of them.
async function storedChanges(groups:PromiseSettledResult<TimedGroup>[]){
 const runs=groups.flatMap(group=>group.status==="fulfilled"?group.value.entries.flatMap(entry=>entry.run??[]):[]);
 const rows=runs.length?await (await db()).all(`SELECT o.run_id,sum(c.previous_seq IS NULL) AS added,sum(c.previous_seq IS NOT NULL) AS changed
  FROM evidence_observations o JOIN evidence_changes c ON c.observation_seq=o.seq
  WHERE o.run_id IN (SELECT value FROM json_each(?)) GROUP BY o.run_id`,JSON.stringify(runs)):[];
 const none=runs.map((run):[string,{new:number;changed:number}]=>[run,{new:0,changed:0}]);
 return new Map([...none,...rows.map((row):[string,{new:number;changed:number}]=>[String(row.run_id),{new:Number(row.added),changed:Number(row.changed)}])]);
}
export async function runFullPipeline(deps:PipelineDeps={}){
 const force=deps.force===true;
 const groups=[deps.crawl??(()=>runScheduledCrawlers({force})),deps.expiry??(()=>trackSource("Expiry sweep",()=>sweepExpiredOpportunities())),deps.funderScan??(()=>runFunderScan({force})),deps.discoveryScan??(()=>runDiscoveryScan({force})),deps.briefs??(()=>trackSource("Summaries",()=>runFundingBriefs(),briefGroupStatus)),deps.awards??(()=>trackSource("USAspending",()=>importAwardBatch())),deps.links??(()=>trackSource("Link checks",()=>runLinkChecks({force}))),deps.reopenWatch??(()=>trackSource("Reopen watch",()=>runReopenWatch()))];
 const now=deps.now??Date.now,limitMs=deps.groupLimitMs??groupLimitMs,record=deps.record??recordRun;
 const startedAt=now();
 const settled=await Promise.allSettled(groups.map((work,index)=>timedGroup(groupNames[index],work,now,limitMs)));
 settled.push(...await Promise.allSettled([timedGroup("money",deps.money??(()=>trackSource("Funder money",()=>rebuildFunderMoney())),now,Math.min(limitMs,40_000))]));
 const unwrap=(r:PromiseSettledResult<TimedGroup>)=>r.status==="fulfilled"
  ?(r.value.ok?r.value.value:{error:r.value.error})
  :{error:groupReason(r.reason)};
 const changes=await storedChanges(settled).catch(()=>new Map());
 const journalled=(r:PromiseSettledResult<TimedGroup>,name:string):PipelineGroup=>r.status==="fulfilled"
  ?journalGroup(r.value,changes)
  :{name,ok:false,ms:0,error:groupReason(r.reason)};
 try{await record({startedAt:new Date(startedAt).toISOString(),finishedAt:new Date(now()).toISOString(),groups:settled.map((r,index)=>journalled(r,groupNames[index]))});}
 catch(error){console.error("Pipeline run journal write failed",error instanceof Error?error.message:String(error));}
 return {crawl:unwrap(settled[0]),expiry:unwrap(settled[1]),funders:unwrap(settled[2]),discovery:unwrap(settled[3]),briefs:unwrap(settled[4]),awards:unwrap(settled[5]),links:unwrap(settled[6]),reopenWatch:unwrap(settled[7]),money:unwrap(settled[8])};
}
function report(names:readonly string[],results:PromiseSettledResult<string|null>[]){
 const summary:Record<string,string>={};
 for(const [index,result] of results.entries()){
  const name=names[index], status=summary[name]=result.status==="rejected"?"error":result.value??"ok";
  if(result.status==="rejected")console.warn("Funding crawl",name,"failed",sourceReason(name)??safeReason(result.reason));
  else if(!healthy.includes(status)){const reason=sourceReason(name);console.warn("Funding crawl",name,status,...(reason?[reason]:[]));}
 }
 return summary;
}
