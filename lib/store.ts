import { createHash, randomUUID } from "node:crypto";
import { hasCompleteTenderCpv, sources, type Source } from "./sources";
import { byListingStatus, catalogMatch, catalogWords, kinds, listingStatus, relevantEvidence, rank, shortlist, type Opportunity, type Profile, type Radar } from "./domain";
import { factSources, rights, type Fact, type FactSource } from "./facts";
import { listFunders, projectFunders } from "./funders";
import { projectCheck } from "./project-check";
import { reader } from "./transport";
import { snapshots } from "./snapshots";
import { perkScore } from "./programs";
import { approvedOpportunities, communityRevision, communitySource } from "./suggestions";
import { archiveStatements, reopenStatements, type PriorOpportunityRow } from "./archive";

import { db, type Statement } from "./database";
import { matchesCatalogFilters,type CatalogInput } from "./catalog-input";
import { observeSource } from "./evidence-ingest";
import { germanGrantRun } from "./foerderdatenbank";
import { activeFundingRanking,rankFundingProfile,rankFundingSearch,type FundingRankingMode } from "./funding-ranking";
import { withTrackRecords } from "./track-record";
import { noteSource,safeReason } from "./run-details";
import { deadLinkSet,withoutDeadLinks } from "./link-checks";
import { opportunityAdditionStatement } from "./opportunity-additions";

const ttl = 20*60*1000;
const inFlight = new Map<Source,Promise<{items: Opportunity[]; warning?: string; status?: "not_due"}>>();
const auditedRead=(name:Source|FactSource,at:string)=>reader({contact:process.env.RADAR_SOURCE_CONTACT,...snapshots(name,rights[name],at)});
function currentSourceRows(name:Source,stored:Opportunity[]){
  return name==="Hacker News" ? stored.every(o=>o.kind==="Market signal") :
    name==="EU Funding & Tenders" || name==="Grants.gov" ? stored.every(o=>o.status) :
    name==="Accelerator directory" ? stored.every(o=>o.kind!=="Growth") :
    name==="Government program links" ? stored.every(o=>o.focusTopics) :
    name==="TED" ? stored.every(hasCompleteTenderCpv) : true;
}
const catalogFreshMs=36*3600*1000;
async function storedSourceRows(name:Source){
  const previous=(await (await db()).all("SELECT scanned,data FROM sources WHERE name = ?",name))[0] as {scanned:string;data:string}|undefined;
  const stored: Opportunity[] = previous ? JSON.parse(previous.data) : [];
  if(!previous||!currentSourceRows(name,stored)){
    if(name==="Government program links"||name==="Accelerator directory"||name==="Official program links")
      return {items:await sources[name](new Date().toISOString())};
    return {items:[],warning:`${name}: catalog unavailable until crawler refresh`};
  }
  if(Date.now()-Date.parse(previous.scanned)>catalogFreshMs)return {items:stored,warning:`${name}: catalog data is stale`};
  return {items:stored};
}
// JSON.parse errors quote the response body and fetch errors can quote the full URL, so both are left out.
function failureReason(error:unknown){
  const parts:string[]=[];
  for(let e=error;e instanceof Error&&parts.length<3;e=e.cause){
    const detail=e instanceof SyntaxError ? "" : e.message||String((e as NodeJS.ErrnoException).code??"");
    parts.push(detail ? `${e.name}: ${detail.replace(/:\/\/\S*/g,"://[redacted]").replace(/\s+/g," ").slice(0,200)}` : e.name);
  }
  return parts.join(" <- ")||"Unknown error";
}
function listingChanges(before:Opportunity[],after:Opportunity[]){
  const text=(item:Opportunity)=>JSON.stringify({...item,fetchedAt:undefined});
  const known=new Map(before.map(item=>[item.id,text(item)]));
  return {new:after.filter(item=>!known.has(item.id)).length,changed:after.filter(item=>known.has(item.id)&&known.get(item.id)!==text(item)).length};
}
export async function sourceRows(name: Source, options: {force?: boolean} = {}) {
  const running = inFlight.get(name);
  if (running) return running;
  const task = (async () => {
    const store = await db();
    const previous = (await store.all("SELECT scanned,data FROM sources WHERE name = ?",name))[0] as {scanned:string;data:string}|undefined;
    const stored: Opportunity[] = previous ? JSON.parse(previous.data) : [];
    const current = currentSourceRows(name,stored);
    if (!options.force && previous && current && Date.now()-Date.parse(previous.scanned) < ttl){noteSource({status:"not_due"});return {items: stored, status: "not_due" as const};}
    const at = new Date().toISOString();
    try {
      const read=auditedRead(name,at);
      const german=name==="Förderdatenbank" ? await germanGrantRun(read,stored,at,process.env.RADAR_SOURCE_CONTACT) : null;
      const {items:found,writes:evidenceWrites,warning} = await observeSource(name,at,german?.read??read);
      const items=german?.merge(found)??found;
      const [priorRows,archivedRows]=await Promise.all([
        store.all("SELECT id,program_id,data FROM opportunities WHERE source=?",name) as Promise<PriorOpportunityRow[]>,
        store.all("SELECT id FROM opportunity_archive WHERE source=?",name) as Promise<{id:string}[]>,
      ]);
      // Un-archiving runs in the same batch as archiving: a returning not-Closed item is
      // deleted from the archive here and skipped by archiveStatements below, so the two
      // never fight. The existing per-item signal INSERT re-signals it ("Newly observed"
      // for delisted returns, "Deadline changed" for expired ones) with no new event type.
      const reopen=reopenStatements(name,archivedRows.map(row=>row.id),items,at);
      const writes:Statement[]=[...evidenceWrites,...reopen.statements,...archiveStatements(name,priorRows,items,at),{sql:"DELETE FROM opportunities WHERE source=?",args:[name]}];
      // One statement per table, whatever the number of listings.
      const insert=(sql:string,rows:unknown[][],...args:string[])=>{if(rows.length)writes.push({sql,args:[JSON.stringify(rows),...args]});};
      insert(`INSERT INTO programs SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]') FROM json_each(?) WHERE true
        ON CONFLICT(id) DO UPDATE SET name=excluded.name WHERE programs.name<>excluded.name`,items.flatMap(item=>item.programId?[[item.programId,item.title]]:[]));
      insert("INSERT INTO opportunities SELECT json_extract(value,'$[0]'),?2,json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?1)",
        items.map(item=>[item.id,item.programId??null,JSON.stringify(item)]),name);
      const signal=(item:Opportunity,id:string,kind:object)=>signalJson({id,title:item.title,source:name,url:item.url,observed:item.postedAt??at,postedAt:item.postedAt,fetchedAt:at,rights:rights[name],
        region:item.region,countries:item.countries,topicText:[item.kind,...(item.focusTopics??[]),item.description??""].join(" ").slice(0,1500),
        opportunityId:item.id,deliveryDeadline:item.deadline,deliveryClosed:item.status==="Closed"||item.sourceClosed===true,...kind} as Signal);
      insert(`INSERT INTO signals SELECT json_extract(value,'$[0]'),?2,json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?1) WHERE true
        ON CONFLICT(id) DO UPDATE SET observed=excluded.observed,data=excluded.data`,
        items.filter(item=>item.signal).map(item=>[item.id,item.postedAt??at,signal(item,item.id,{kind:"Market signal"})]),name);
      // Only listings that look new or moved are sent, and the database compares them once more with the
      // listings it holds now, so two refreshes at the same time don't journal the same change twice.
      const deadlines=new Map(stored.map(item=>[item.id,item.deadline??null]));
      insert(`INSERT INTO signals WITH prior AS MATERIALIZED (
         SELECT json_extract(p.value,'$.id') AS id,json_extract(p.value,'$.deadline') AS deadline FROM sources,json_each(sources.data) p WHERE sources.name=?2)
        SELECT json_extract(n.value,'$[0]'),?2,CASE WHEN prior.id IS NULL THEN json_extract(n.value,'$[1]') ELSE ?3 END,
         CASE WHEN prior.id IS NULL THEN json_extract(n.value,'$[2]') ELSE json_extract(n.value,'$[3]') END
        FROM json_each(?1) n JOIN sources ON sources.name=?2 LEFT JOIN prior ON prior.id=json_extract(n.value,'$[4]')
        WHERE prior.id IS NULL OR prior.deadline IS NOT json_extract(n.value,'$[5]')`,
        (previous?items:[]).filter(item=>!item.signal&&(!deadlines.has(item.id)||deadlines.get(item.id)!==(item.deadline??null))).map(item=>{
          const id=`${item.id}-${at}-${randomUUID()}`;
          return [id,item.postedAt??at,signal(item,id,{kind:"Newly observed"}),signal(item,id,{kind:"Deadline changed",observed:at,deadline:item.deadline}),item.id,item.deadline];
        }),name,at);
      // A first snapshot is the baseline (all listings count as additions); later snapshots
      // only report the ids that were not in the stored listings.
      const knownIds=new Set(stored.map(item=>item.id));
      const additions=opportunityAdditionStatement({source:name,at,baseline:!previous,items:previous?items.filter(item=>!knownIds.has(item.id)):items});
      if(additions)writes.push(additions);
      writes.push({sql:"INSERT INTO sources VALUES (?,?,?) ON CONFLICT(name) DO UPDATE SET scanned=excluded.scanned,data=excluded.data",args:[name,at,JSON.stringify(items)]});
      await store.batch(writes);
      noteSource({found:items.length,...listingChanges(stored,items),...(warning&&{reason:warning})});
      return {items,warning};
    } catch(error) {
      console.warn("Source refresh failed",name,failureReason(error));
      noteSource({reason:safeReason(error)});
      const items=name==="TED" ? stored.filter(hasCompleteTenderCpv) : stored;
      return {items, warning: `${name}: ${previous && (name!=="TED" || items.length) ? "showing cached listings" : "temporarily unavailable"}`};
    }
  })();
  inFlight.set(name,task);
  try { return await task; } finally { inFlight.delete(name); }
}
const ongoing=new Map<FactSource,Promise<string|undefined>>();
export function refreshFacts(name:FactSource, options:{force?:boolean} = {}):Promise<string|undefined>{
  const existing=ongoing.get(name);if(existing)return existing;
  const task=(async()=>{
    if(name==="SEC EDGAR" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.RADAR_SOURCE_CONTACT??"")){noteSource({reason:"no contact email configured"});return "SEC EDGAR: set a crawler contact email to enable";}
    const store=await db();
    const last=(await store.all("SELECT scanned FROM fact_runs WHERE source=?",name))[0]?.scanned;
    if(!options.force&&typeof last==="string"&&Date.now()-Date.parse(last)<20*3600*1000){noteSource({status:"not_due"});return "not_due";}
    const at=new Date().toISOString();
    try{
      const rows=await factSources[name](auditedRead(name,at),at);
      const writes:Statement[]=[];
      for(const f of rows){
        const table=f.entityType==="Investor" ? "investors" : "programs";
        writes.push({sql:`INSERT INTO ${table} VALUES (?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name`,args:[f.entityId,f.entity]});
        writes.push({sql:"INSERT INTO evidence VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",args:[f.id,name,f.entityId,JSON.stringify(f)]});
        if(f.kind==="Regulatory filing"){
          writes.push({sql:"INSERT OR IGNORE INTO signals VALUES (?,?,?,?)",args:[f.id,name,at,signalJson({id:f.id,title:f.entity,kind:f.title,source:name,url:f.url,observed:f.observed??at,rights:f.rights})]});
        }
      }
      writes.push({sql:"INSERT INTO fact_runs VALUES (?,?) ON CONFLICT(source) DO UPDATE SET scanned=excluded.scanned",args:[name,at]});
      await store.batch(writes);
      noteSource({found:rows.length});
      return;
    }catch(error){
      console.warn("Fact refresh failed",name,failureReason(error));
      noteSource({reason:safeReason(error)});
      return `${name}: ${last?"showing cached evidence":"temporarily unavailable"}`;
    }
  })().finally(()=>ongoing.delete(name));
  ongoing.set(name,task);return task;
}
type Signal={id:string;title:string;kind:string;source:string;url:string;observed:string;rights:string;postedAt?:string;fetchedAt?:string;deadline?:string|null;
 region?:Opportunity["region"];countries?:string[];topicText?:string;opportunityId?:string;deliveryDeadline?:string|null;deliveryClosed?:boolean};
const signalJson=(signal:Signal)=>JSON.stringify({...signal,searchText:" "+catalogWords(signal.title).join(" ")+" "});
const updateTypes:Record<string,string>={
 "Newly observed":"opportunity.new",
 "Deadline changed":"opportunity.deadline_changed",
 "Market signal":"market.signal",
 "Form D pooled investment fund notice":"market.regulatory_filing",
 "Funder newly tracked":"funder.new",
 "Funder status changed":"funder.status_changed",
};
export const agentUpdateTypes:readonly string[]=[...Object.values(updateTypes),"signal.unknown"];
const httpsUrl=(value:unknown)=>{
 if(typeof value!=="string"||value.length>2048||!/^https:\/\//i.test(value)||/[\s\\]/.test(value))return null;
 const url=URL.parse(value);
 return url?.protocol==="https:"&&!url.username&&!url.password?value:null;
};
export async function fundingJournalPage(cursor:number,limit:number,typeFilter?:string){
 const store=await db();
 const rows=await store.all("SELECT seq,source,observed,data FROM signal_events WHERE seq>? ORDER BY seq LIMIT ?",cursor,limit+1);
 const page=rows.slice(0,limit);
 const events=page.flatMap(row=>{
  let value:Partial<Signal>;
  try{value=JSON.parse(String(row.data)) as Partial<Signal>;}catch{return [];}
  if(!value||typeof value!=="object")return [];
  const url=httpsUrl(value.url);
  const source=typeof value.source==="string"&&value.source?value.source:typeof row.source==="string"?row.source:null;
  const observedAt=typeof value.observed==="string"&&value.observed?value.observed:typeof row.observed==="string"?row.observed:null;
  if(!url||!source||!observedAt||typeof value.id!=="string"||!value.id||typeof value.title!=="string"||!value.title||typeof value.kind!=="string"||!value.kind)return [];
  const type=Object.hasOwn(updateTypes,value.kind)?updateTypes[value.kind]:"signal.unknown";
  if(typeFilter&&type!==typeFilter)return [];
  const countries=Array.isArray(value.countries)?value.countries.filter(code=>typeof code==="string"&&/^[A-Z]{2}$/.test(code)):[];
  const deadline=value.deliveryDeadline??value.deadline;
  return [{seq:Number(row.seq),region:value.region,countries,topicText:typeof value.topicText==="string"?value.topicText:"",
   opportunityId:typeof value.opportunityId==="string"?value.opportunityId:null,
   deadline:typeof deadline==="string"?deadline:null,closed:value.deliveryClosed===true,
   item:{id:value.id,type,observedAt,source,title:value.title,url,kind:value.kind,
   ...(typeof value.postedAt==="string"?{postedAt:value.postedAt}:{}),
   ...(typeof value.fetchedAt==="string"?{fetchedAt:value.fetchedAt}:{}),
   ...(typeof value.rights==="string"?{rights:value.rights}:{}),
   ...(type==="opportunity.deadline_changed"&&(typeof value.deadline==="string"||value.deadline===null)?{newDeadline:value.deadline}:{}),
  }}];
 });
 return {cursor:String(page.length?Number(page.at(-1)!.seq):cursor),hasMore:rows.length>limit,events};
}
export async function agentUpdates(cursor=0,limit=50,typeFilter?:string){
 const page=await fundingJournalPage(cursor,limit,typeFilter);
 return {...page,events:page.events.map(event=>event.item)};
}
type QueryResult<T>={items:T[];warning?:string};
const ukCompetitionTitle=(title:string)=>title.toLowerCase().replace(/&/g," and ").match(/[\p{L}\p{N}]+/gu)?.join(" ");
const ukCompetitionUrl=(url:string)=>{
  const parsed=URL.parse(url);
  return parsed && parsed.hostname.replace(/^www\./,"")+parsed.pathname.replace(/\/+$/,"");
};
export function mergeOpportunities(rows:Opportunity[],mergedIds?:Map<string,string>) {
  const byId=new Map<string,Opportunity>();
  const statusEvidence=(row:Opportunity)=>row.sourceClosed?2:row.synopsisStatusVerified?1:0;
  for(const row of rows){
    const earlier=byId.get(row.id);
    if(earlier?.source==="Grants.gov"&&row.source==="Grants.gov"&&row.fetchedAt===earlier.fetchedAt){
      const evidence=statusEvidence(row)-statusEvidence(earlier);
      if(evidence){
        if(evidence>0)byId.set(row.id,row);
        continue;
      }
    }
    if(!earlier || row.description || (!earlier.description&&row.fetchedAt>earlier.fetchedAt)) byId.set(row.id,row);
  }
  const innovate=[...byId.values()].filter(row=>row.source==="Innovate UK");
  for(const row of byId.values()){
    if(row.source!=="UK Find a Grant") continue;
    const url=ukCompetitionUrl(row.url),title=ukCompetitionTitle(row.title),day=row.deadline?.slice(0,10);
    const exact=url && innovate.find(candidate=>ukCompetitionUrl(candidate.url)===url);
    const similar=title && day ? innovate.filter(candidate=>ukCompetitionTitle(candidate.title)===title &&
      candidate.deadline?.slice(0,10)===day) : [];
    const match=exact || (similar.length===1 ? similar[0] : undefined);
    if(!match) continue;
    const current=byId.get(match.id)!;
    const timed=row.deadline?.includes("T") && row.deadline.slice(0,10)===current.deadline?.slice(0,10);
    byId.set(match.id,{...current,description:current.description??row.description,amount:current.amount??row.amount,
      ...(current.amount===null && row.awardFloor ? {awardFloor:row.awardFloor}:{}),
      ...(!current.subdivisions?.length && row.subdivisions?.length ? {subdivisions:row.subdivisions}:{}),
      ...(timed?{deadline:row.deadline,status:row.status}:{})});
    byId.delete(row.id);
    mergedIds?.set(row.id,match.id);
  }
  return [...byId.values()];
}
function opportunityText(o:Opportunity){
  return [o.title,o.source,o.kind,o.description,o.programme,o.eligibility,o.kind==="VC"?"venture capital investor":"",o.id].join(" ");
}
export async function catalog(query:CatalogInput={},funderOffset=0){
  const term=query.q?.trim()??"";
  const general=await Promise.all((Object.keys(sources) as Source[]).filter(n=>!query.source||n===query.source).map(storedSourceRows));
  const store=await db(), limit=query.limit??24;
  const isMatch=(s:string)=>catalogMatch(term,s);
  const filter=(s:string)=>!query.source||query.source===s;
  const warnings=[...new Set(general.flatMap(x=>x.warning?[x.warning]:[]))];
  const signalWords=[...new Set(catalogWords(term))];
  const [evidence,signals,community,dead]=await Promise.all([
    store.all("SELECT data FROM evidence WHERE (?1 IS NULL OR source=?1) ORDER BY rowid DESC",query.source??null),
    store.remote ? store.all(`SELECT json_remove(data,'$.searchText') AS data FROM signals WHERE (?1 IS NULL OR source=?1)${signalWords.map(()=> " AND instr(json_extract(data,'$.searchText'),?)>0").join("")} ORDER BY observed DESC LIMIT ?`,query.source??null,...signalWords.map(word=>" "+word+" "),limit) :
      store.all(`SELECT json_remove(data,'$.searchText') AS data FROM signals WHERE (?1 IS NULL OR source=?1)
       AND catalog_match(?2,json_extract(data,'$.title')) ORDER BY observed DESC LIMIT ?3`,query.source??null,term,limit),
    filter(communitySource)?approvedOpportunities():Promise.resolve([]),
    deadLinkSet(),
  ]);
  const asOf=new Date().toISOString();
  const eligible=withoutDeadLinks(mergeOpportunities([...community,...general.flatMap(x=>x.items)]),dead)
   .filter(x=>!x.signal && (term || listingStatus(x,asOf)!=="Closed")&&matchesCatalogFilters(x,query,asOf));
  const baseline=eligible.filter(x=>isMatch(opportunityText(x))).sort(byListingStatus);
  const results=term&&await activeFundingRanking(store)==="hybrid"?await rankFundingSearch(store,eligible,baseline,term,asOf):baseline;
  const offset=query.offset??0;
  const funders=filter("Funder directory") ? (await listFunders())
    .filter(f=>isMatch([f.name,f.kind,f.status,...f.focusTopics,f.hq?.country??"",...f.markets].join(" "))) : [];
  return {
    opportunities:results.slice(offset,offset+limit),totalOpportunities:results.length,
    evidence:evidence.map(row=>JSON.parse(String(row.data)) as Fact).filter(x=>filter(x.source)&&isMatch([x.source,x.entity,x.title].join(" "))).sort((a,b)=>(b.observed??"").localeCompare(a.observed??"")).slice(0,limit),
    signals:signals.map(row=>JSON.parse(String(row.data)) as Signal),
    funders:funders.slice(funderOffset,funderOffset+limit),totalFunders:funders.length,
    warnings,
  };
}
export async function fundingDetails(id:string){
  const store=await db();
  const [stored,topical,community,funders]=await Promise.all([
    store.all("SELECT data FROM opportunities WHERE id=?",id),
    store.all(`SELECT j.value AS data FROM topical_cache c,json_each(c.data) j WHERE c.expires>?
      AND json_extract(j.value,'$.id')=? ORDER BY c.expires DESC`,Date.now(),id),
    approvedOpportunities(),
    listFunders(),
  ]);
  const opportunity=[...stored,...topical].map(row=>JSON.parse(String(row.data)) as Opportunity)
    .find(row=>row.id===id&&!row.signal&&row.kind!=="Market signal"&&kinds.includes(row.kind))??community.find(row=>row.id===id);
  if(opportunity){
    const [record]=await withTrackRecords([opportunity]);
    return {type:"opportunity" as const,opportunity:record};
  }
  const funder=funders.find(row=>row.id===id);
  if(!funder)return null;
  const [record]=await withTrackRecords([funder]);
  return {type:"funder" as const,funder:record};
}
async function loadRadar(p:Profile,mode:FundingRankingMode){
  const storedFacts:Promise<QueryResult<Fact>>=(async()=>({items:(await (await db()).all("SELECT data FROM evidence"))
    .map(row=>JSON.parse(String(row.data)) as Fact)}))();
  const [general,facts,community,funders,dead]=await Promise.all([
    Promise.all((Object.keys(sources) as Source[]).filter(name=>name!=="Hacker News").map(storedSourceRows)),
    storedFacts,
    approvedOpportunities(),
    projectFunders(),
    deadLinkSet(),
  ]);
  const all=withoutDeadLinks(mergeOpportunities([...community,...general.flatMap(x=>x.items)]),dead);
  const warnings=[...new Set(general.flatMap(r=>r.warning?[r.warning]:[]))];
  const now=Date.now();
  const matches=mode==="hybrid"?await rankFundingProfile(await db(),all,funders,p,now):null;
  const result:Radar={matches:await withTrackRecords(matches??shortlist(rank(all,p,now))),evidence:relevantEvidence(facts.items,p).slice(0,8),warnings,scannedAt:new Date(now).toISOString(),
    projectCheck:projectCheck(p,all,funders,now)};
  return {result,cacheable:mode==="baseline"||matches!==null};
}
export async function radar(p:Profile):Promise<Radar>{
  return (await loadRadar(p,"baseline")).result;
}
const pendingScans=new Map<string,Promise<Radar|null>>();
export function completedRadar(p:Profile,scope:string,load?:(p:Profile)=>Promise<Radar>):Promise<Radar>;
export function completedRadar(p:Profile,scope:string,load:undefined,beforeScan:()=>Promise<boolean>):Promise<Radar|null>;
export async function completedRadar(p:Profile,scope:string,load?:(p:Profile)=>Promise<Radar>,beforeScan?:()=>Promise<boolean>):Promise<Radar|null>{
  const store=await db(),mode=load?"baseline":await activeFundingRanking(store);
  const key=createHash("sha256").update(JSON.stringify([
    scope,mode,p.sector,p.description,p.stage,p.region,[...new Set(p.needs)].sort(),p.priorNihAward===true,p.plansClinicalTrial===true,
    p.companyCountry,p.companySubdivision,p.developerCountries??[],p.developerSubdivisions??[],
    p.traction,p.teamSize,p.raiseTarget,await communityRevision(),
  ])).digest("hex");
  let pending;
  while((pending=pendingScans.get(key))){
    const result=await pending;
    if(result)return result;
  }
  const task=(async()=>{
    const cached=(await store.all("SELECT data FROM completed_scans WHERE key=? AND expires>?",key,Date.now()))[0];
    if(cached){
      const result=JSON.parse(String(cached.data)) as Radar;
      if(!load&&result.matches.some(match=>!match.trackRecord))result.matches=await withTrackRecords(result.matches);
      return result;
    }
    if(beforeScan&&!await beforeScan())return null;
    const {result,cacheable}=load?{result:await load(p),cacheable:true}:await loadRadar(p,mode);
    if(!cacheable)return result;
    const now=Date.now();
    await store.batch([
      {sql:"DELETE FROM completed_scans WHERE expires<=?",args:[now]},
      {sql:"INSERT INTO completed_scans VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET expires=excluded.expires,data=excluded.data",
       args:[key,now+(result.warnings.length?30_000:300_000),JSON.stringify(result)]},
    ]);
    return result;
  })().finally(()=>pendingScans.delete(key));
  pendingScans.set(key,task);
  return task;
}
export async function builderBundle(profile?:Profile) {
  const results=await Promise.all([storedSourceRows("Accelerator directory"),storedSourceRows("Official program links")]);
  return results.flatMap(r=>r.items).filter(item=>item.kind==="Perks")
    .sort((a,b)=>perkScore(b,profile)-perkScore(a,profile));
}
export async function saved(id:string){
  const store=await db();
  for(;;){
    const row=(await store.all("SELECT data,digest FROM profiles WHERE id=?",id))[0] as {data:string;digest:string|null}|undefined;
    if(!row) return null;
    const digest=row.digest ? JSON.parse(row.digest) as Radar : null;
    if(digest&&!digest.scanId){
      digest.scanId=randomUUID();
      if(!await store.run("UPDATE profiles SET digest=? WHERE id=? AND digest=?",JSON.stringify(digest),id,row.digest))continue;
    }
    if(digest) digest.matches=digest.matches.filter(o=>o.source!=="TED" || hasCompleteTenderCpv(o));
    return {profile:JSON.parse(row.data) as Profile,digest};
  }
}
export async function save(id:string,p:Profile,digest:Radar){
  await (await db()).run("INSERT INTO profiles (id,data,digest,updated) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,digest=excluded.digest,updated=excluded.updated",id,JSON.stringify(p),JSON.stringify(digest),new Date(Date.now()).toISOString());
}
const tokenHash=(token:string)=>createHash("sha256").update(token).digest("hex");
export async function digestSubscription(id:string) {
  const row=(await (await db()).all("SELECT confirmed,expires FROM digest_subscriptions WHERE profile_id=?",id))[0];
  return row?.confirmed ? "subscribed" : row && Number(row.expires)>Date.now() ? "pending" : "off";
}
export async function requestSubscription(id:string,email:string,token:string,unsubscribe:string) {
  return (await (await db()).run(`INSERT INTO digest_subscriptions (profile_id,email,confirmation,expires,unsubscribe)
    VALUES (?,?,?,?,?) ON CONFLICT(profile_id) DO UPDATE SET email=excluded.email,confirmation=excluded.confirmation,
    expires=excluded.expires,unsubscribe=excluded.unsubscribe,confirmed=NULL,sent=NULL
    WHERE digest_subscriptions.confirmed IS NULL AND digest_subscriptions.expires <= ?`,id,email,tokenHash(token),Date.now()+86400000,unsubscribe,Date.now()))>0;
}
export async function confirmSubscription(token:string) {
  return (await (await db()).run("UPDATE digest_subscriptions SET confirmed=? WHERE confirmation=? AND expires>? AND confirmed IS NULL",Date.now(),tokenHash(token),Date.now()))>0;
}
export async function cancelPendingSubscription(id:string) {
  return (await (await db()).run("DELETE FROM digest_subscriptions WHERE profile_id=? AND confirmed IS NULL AND expires>?",id,Date.now()))>0;
}
export async function unsubscribeDigest(token:string) {
  return (await (await db()).run("DELETE FROM digest_subscriptions WHERE unsubscribe=?",token))>0;
}
export async function subscriptions(){
  return (await (await db()).all(`SELECT p.id,p.data,p.updated,json_extract(p.digest,'$.scanId') AS scan_id,s.sent,s.email,s.unsubscribe FROM profiles p JOIN digest_subscriptions s
    ON p.id=s.profile_id WHERE s.confirmed IS NOT NULL`))
    .map(row=>({id:String(row.id),profile:JSON.parse(String(row.data)) as Profile,sent:row.sent ? String(row.sent) : null,
      email:String(row.email),unsubscribe:String(row.unsubscribe),version:{updated:String(row.updated),scanId:typeof row.scan_id==="string"?row.scan_id:null}}));
}
export async function updateDigest(id:string,digest:Radar,version:{updated:string;scanId:string|null}){
  return (await (await db()).run("UPDATE profiles SET digest=? WHERE id=? AND updated=? AND json_extract(digest,'$.scanId') IS ?",
    JSON.stringify({...digest,scanId:randomUUID()}),id,version.updated,version.scanId))>0;
}
export async function canDeliverDigest(id:string,unsubscribe:string){
  return Boolean((await (await db()).all("SELECT 1 FROM digest_subscriptions WHERE profile_id=? AND unsubscribe=? AND confirmed IS NOT NULL",id,unsubscribe))[0]);
}
export async function markSent(id:string,week:string){
  await (await db()).run("UPDATE digest_subscriptions SET sent=? WHERE profile_id=?",week,id);
}
