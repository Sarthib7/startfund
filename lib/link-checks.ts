import {db} from "./database";
import {deadStatus,probeLink,type LinkProbe} from "./funders";
import {funderOffers} from "./offers";
import {programOffers} from "./program-offers";
import {quoteFound} from "./quote-match";
import {noteSource} from "./run-details";
import {httpsUrl,maxLinkTargets,type LinkRenderTarget,type LinkTargetList} from "./link-render-targets";
import type {Source} from "./sources";

export {quoteFound} from "./quote-match";

// Runner: checks whether a catalog link and a program's offer link still work, and whether an
// amount we quote is still on the page. A link gone on two checks on different days is hidden
// from matches and Browse (lib/store.ts) through deadLinkSet()/withoutDeadLinks
// below; it returns on its own once a check finds it live again. Reused fetcher: lib/funders.ts's
// probeLink, the same one the funder-directory sync uses.

export type LinkState="ok"|"gone"|"unknown";
export type QuoteState="found"|"missing";
type Row={url:string;state:string;http_status:number|null;failures:number;first_gone:string|null;
 checked:string;next_check:string;reported:number;needs_browser:number;quote_state:string|null};

// These sources are refreshed daily and their URLs are built from a record id at a scale (thousands
// of rows) that would crowd out every other link in the batch. A reported link is checked anyway,
// because collectBatch() below always includes reported rows regardless of their source.
const idGeneratedDaily=new Set<Source>(["Grants.gov","TED","EU Funding & Tenders"]);

const dayMs=86_400_000;
const okAfterMs=14*dayMs, goneAfterMs=1*dayMs, unknownAfterMs=3*dayMs;
export const defaultBatchSize=40;
const atOnce=5, batchMs=150_000;
const thinPageChars=300;
const epoch=new Date(0).toISOString();

// Every offer's source link and its exact quote, static (lib/program-offers.ts) and published-figure
// (lib/offers.ts, read once per run). The first quote seen for a URL wins; programs don't repeat a URL.
async function offerQuotes():Promise<Map<string,string>>{
 const quotes=new Map<string,string>();
 for(const offer of Object.values(programOffers).flat())if(!quotes.has(offer.url))quotes.set(offer.url,offer.quote);
 for(const offers of (await funderOffers()).values())for(const offer of offers)if(!quotes.has(offer.url))quotes.set(offer.url,offer.quote);
 return quotes;
}
async function catalogUrls():Promise<Set<string>>{
 const rows=await (await db()).all("SELECT name,data FROM sources");
 const urls=new Set<string>();
 for(const row of rows){
  if(idGeneratedDaily.has(String(row.name) as Source))continue;
  let items:{url?:string;signal?:boolean}[];
  try{items=JSON.parse(String(row.data));}catch{continue;}
  for(const item of items)if(item.url&&!item.signal)urls.add(item.url);
 }
 return urls;
}
// Every link worth checking: catalog and program listings, plus every offer's source link, deduped by
// URL, each with its quote when it has one.
export async function linkTargets():Promise<Map<string,string|undefined>>{
 const [catalog,quotes]=await Promise.all([catalogUrls(),offerQuotes()]);
 const targets=new Map<string,string|undefined>();
 for(const url of catalog)targets.set(url,quotes.get(url));
 for(const [url,quote] of quotes)if(!targets.has(url))targets.set(url,quote);
 return targets;
}

// The browser job never sees the database. This export carries only the capped URLs that asked
// for a browser plus their quote, oldest next_check first, with URL as a stable tie-break. Eligible
// rows are rotated by UTC day so all of them are reached over successive days.
export async function exportBrowserLinkTargets(options:{limit?:number;now?:number}={}):Promise<LinkTargetList>{
 const limit=options.limit??maxLinkTargets;
 if(!Number.isInteger(limit)||limit<1||limit>maxLinkTargets)throw new Error("Invalid browser target limit");
 const rows=await (await db()).all("SELECT url FROM link_checks WHERE needs_browser=1 AND url LIKE 'https://%' ORDER BY next_check ASC, url ASC");
 const utcDay=Math.floor((options.now??Date.now())/dayMs);
 const startIndex=rows.length?(utcDay*limit)%rows.length:0;
 const rotated=rows.slice(startIndex).concat(rows.slice(0,startIndex));
 const quotes=await linkTargets();
 const targets:LinkRenderTarget[]=[];
 for(const row of rotated.slice(0,limit)){
  const url=String(row.url);
  if(!httpsUrl(url))continue;
  const quote=quotes.get(url);
  targets.push({url,quote:quote&&quote.length<=500?quote:null});
 }
 return {version:1,targets};
}

export type ProbeInput={status:number|null;redirectedHome:boolean;text:string;bodyFetched:boolean};
export type Applied={state:LinkState;httpStatus:number|null;failures:number;firstGone:string|null;
 nextCheck:string;needsBrowser:0|1;quoteState:QuoteState|null;goneConfirmed:boolean;recovered:boolean};
// Pure state machine: 404/410 is gone; a redirect of a deep link to the home page and every
// 401/403/429/5xx/network/timeout response is unknown, never gone. Two "gone" sightings on different
// calendar days confirm it; one "ok" sighting un-confirms it, whatever the link's prior state.
export function applyProbe(row:Row|undefined,probe:ProbeInput,quote:string|undefined,nowIso:string):Applied{
 const live=probe.status===null?null:deadStatus(probe.status);
 const classification:LinkState=probe.redirectedHome?"unknown":live===false?"gone":live===true?"ok":"unknown";
 const prior=row?.state as LinkState|undefined;
 let state:LinkState=prior??"unknown", firstGone=row?.first_gone??null, goneConfirmed=false, recovered=false;
 if(classification==="ok"){recovered=prior==="gone";state="ok";firstGone=null;}
 else if(classification==="gone"&&prior!=="gone"){
  const today=nowIso.slice(0,10);
  if(firstGone&&firstGone.slice(0,10)!==today){state="gone";goneConfirmed=true;}
  else if(!firstGone)firstGone=nowIso;
 } else if(classification!=="gone"&&prior!=="gone")state="unknown";
 const failures=classification==="ok"?0:(row?.failures??0)+1;
 const interval=state==="ok"?okAfterMs:classification==="gone"?goneAfterMs:unknownAfterMs;
 const quoteState:QuoteState|null=quote?(probe.bodyFetched?(quoteFound(probe.text,quote)?"found":"missing"):(row?.quote_state as QuoteState|null??null)):null;
 const needsBrowser:0|1=probe.status===403?1:probe.bodyFetched?(probe.text.length<thinPageChars?1:0):((row?.needs_browser??0) as 0|1);
 return {state,httpStatus:probe.status,failures,firstGone,nextCheck:new Date(Date.parse(nowIso)+interval).toISOString(),needsBrowser,quoteState,goneConfirmed,recovered};
}
// A quote is only checked against real page text: a blocked/erroring/redirected-home response
// never had its text read, so quote_state carries over unchanged (see applyProbe) rather than
// being marked missing for lack of data.
function toProbeInput(probe:LinkProbe,wantBody:boolean):ProbeInput{
 const bodyFetched=wantBody&&!probe.redirectedHome&&probe.status!==null&&probe.status<400;
 return {status:probe.status,redirectedHome:probe.redirectedHome,text:probe.text,bodyFetched};
}
async function writeApplied(url:string,applied:Applied){
 await (await db()).run(`UPDATE link_checks SET state=?,http_status=?,failures=?,first_gone=?,checked=?,next_check=?,reported=0,needs_browser=?,quote_state=? WHERE url=?`,
  applied.state,applied.httpStatus,applied.failures,applied.firstGone,new Date().toISOString(),applied.nextCheck,applied.needsBrowser,applied.quoteState,url);
}

export type RunLinkChecksDeps={now?:()=>number;probe?:(url:string,options:{body?:boolean})=>Promise<LinkProbe>;limit?:number;force?:boolean};
export type RunLinkChecksResult={checked:number;goneConfirmed:number;recovered:number;skipped:number};
export async function runLinkChecks(deps:RunLinkChecksDeps={}):Promise<RunLinkChecksResult>{
 const now=deps.now??Date.now, probe=deps.probe??probeLink, limit=deps.limit??defaultBatchSize;
 const store=await db();
 const targets=await linkTargets();
 if(targets.size)await store.batch([...targets.keys()].map(url=>({
  sql:"INSERT INTO link_checks(url,state,checked,next_check) VALUES (?,'unknown',?,?) ON CONFLICT(url) DO NOTHING",args:[url,epoch,epoch]})));
 const nowIso=new Date(now()).toISOString();
 const due=(await store.all(deps.force?"SELECT * FROM link_checks ORDER BY reported DESC,next_check LIMIT ?":"SELECT * FROM link_checks WHERE reported=1 OR next_check<=? ORDER BY reported DESC,next_check LIMIT ?",...(deps.force?[limit]:[nowIso,limit]))) as unknown as Row[];
 let goneConfirmed=0,recovered=0;
 // A few at a time, and no new ones once the group's share of the run is used up. The rest stay due.
 const stopAt=now()+batchMs;
 let checked=0;
 for(let at=0;at<due.length&&now()<stopAt;at+=atOnce)await Promise.all(due.slice(at,at+atOnce).map(async row=>{
  const quote=targets.get(row.url);
  const probed=await probe(row.url,{body:Boolean(quote)});
  const applied=applyProbe(row,toProbeInput(probed,Boolean(quote)),quote,nowIso);
  await writeApplied(row.url,applied);
  checked++;
  if(applied.goneConfirmed)goneConfirmed++;
  if(applied.recovered)recovered++;
 }));
 noteSource({found:targets.size,changed:goneConfirmed+recovered});
 return {checked,goneConfirmed,recovered,skipped:Math.max(0,targets.size-checked)};
}

// Set of links two different days have found gone: lib/store.ts's catalog() and loadRadar() both
// filter their merged listings through withoutDeadLinks() with this, the one shared place a dead
// listing disappears from matches and Browse. It returns by itself once a later check finds it live.
export async function deadLinkSet():Promise<Set<string>>{
 const rows=await (await db()).all("SELECT url FROM link_checks WHERE state='gone'");
 return new Set(rows.map(row=>String(row.url)));
}
export function withoutDeadLinks<T extends {url:string}>(items:T[],dead:Set<string>):T[]{
 return dead.size?items.filter(item=>!dead.has(item.url)):items;
}

// A ticket's relatedUrl, when it names a link we track, jumps the queue at the next run.
export async function markReported(url:string|null|undefined):Promise<void>{
 if(!url)return;
 await (await db()).run("UPDATE link_checks SET reported=1 WHERE url=?",url);
}

export type LinkCheckSummary={counts:Record<LinkState,number>;gone:{url:string;checked:string}[];missingQuotes:{url:string;checked:string}[]};
export async function linkCheckSummary(limit=50):Promise<LinkCheckSummary>{
 const store=await db();
 const [counts,gone,missing]=await Promise.all([
  store.all("SELECT state,count(*) AS n FROM link_checks GROUP BY state"),
  store.all("SELECT url,checked FROM link_checks WHERE state='gone' ORDER BY checked DESC LIMIT ?",limit),
  store.all("SELECT url,checked FROM link_checks WHERE quote_state='missing' ORDER BY checked DESC LIMIT ?",limit),
 ]);
 const tally:Record<LinkState,number>={ok:0,gone:0,unknown:0};
 for(const row of counts){const state=String(row.state) as LinkState;if(Object.hasOwn(tally,state))tally[state]=Number(row.n);}
 return {counts:tally,
  gone:gone.map(row=>({url:String(row.url),checked:String(row.checked)})),
  missingQuotes:missing.map(row=>({url:String(row.url),checked:String(row.checked)}))};
}

export type LinkHealth={now:number;targets:number;tracked:number;missingTargets:number;orphaned:number;
 state:Record<LinkState,number>;due:number;reported:number;needsBrowser:number;missingQuotes:number;
 lastChecked:string|null};
// Read-only stand of the links we track, for a status panel. Reads linkTargets() and link_checks
// only: nothing is probed, fetched or written, so now decides only what still counts as due. Every
// link_checks row counts wherever it stands: missingTargets are targets with no check row yet,
// orphaned are check rows whose link is no longer a target.
export async function linkHealth(now=Date.now()):Promise<LinkHealth>{
 const targets=await linkTargets();
 const rows=await (await db()).all("SELECT url,state,checked,next_check,reported,needs_browser,quote_state FROM link_checks");
 const nowIso=new Date(now).toISOString();
 const state:Record<LinkState,number>={ok:0,gone:0,unknown:0};
 const seen=new Set<string>();
 let due=0,reported=0,needsBrowser=0,missingQuotes=0,lastChecked:string|null=null;
 for(const row of rows){
  const url=String(row.url);
  seen.add(url);
  const rowState=String(row.state) as LinkState;
  if(Object.hasOwn(state,rowState))state[rowState]++;
  if(String(row.next_check)<=nowIso)due++;
  if(Number(row.reported)===1)reported++;
  if(Number(row.needs_browser)===1)needsBrowser++;
  if(row.quote_state==="missing")missingQuotes++;
  const checked=String(row.checked);
  if(lastChecked===null||checked>lastChecked)lastChecked=checked;
 }
 let missingTargets=0,orphaned=0;
 for(const url of targets.keys())if(!seen.has(url))missingTargets++;
 for(const url of seen)if(!targets.has(url))orphaned++;
 return {now,targets:targets.size,tracked:rows.length,missingTargets,orphaned,state,due,reported,needsBrowser,missingQuotes,lastChecked};
}
