import {db,type Statement} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";
import {cordisProject,cordisUrl,horizon,rights} from "./facts";
import {noteSource} from "./run-details";
import type {Reader} from "./transport";

const eicProjects=["101217884","101248098","101247935"];
const sampleSize=3;
const html={headers:{accept:"text/html"}};
export const outcomeSources={
 "CORDIS program awards":{
  name:"CORDIS program awards",url:horizon,market:"EU",authoritative:true,rights:rights.CORDIS,budget:8,currency:"EUR",version:"program-awards-v2",
  identifiers:{"eic-accelerator":["funding_scheme","HORIZON-EIC-ACC"],"horizon-europe":["framework_programme","HORIZON"]},
 },
 // Not crawled, only describes stored awards: UKRI retired this API (HTTP 410, checked 2026-12-27)
 // and robots.txt disallows /api, the path of its replacement.
 "UKRI GtR program awards":{
  currency:"GBP",
 },
} as const;
export const crawledOutcomes=["CORDIS program awards"] as const;
export type OutcomeSource=typeof crawledOutcomes[number];
type ProgramAward={id:string;funderId:string;url:string;observed:string|null;amount:number|null;country?:string|null;fields?:string[][]};

const eicScheme=/name=['"]DCSext\.w_pro_funding['"]\s+content=['"]HORIZON-EIC-ACC\s+-/;
const horizonBreadcrumb=/"item"\s*:\s*"https:\/\/cordis\.europa\.eu\/programme\/id\/HORIZON"/;

function cordisAward(body:string,id:string,funderId:"eic-accelerator"|"horizon-europe"):ProgramAward{
 const {id:grant,observed,amount,country,fields}=cordisProject(body);
 if(grant!==id||!horizonBreadcrumb.test(body)||(funderId==="eic-accelerator"&&!eicScheme.test(body)))
  throw new Error("CORDIS project does not match the requested award and programme");
 return {id,funderId,url:cordisUrl(id),observed,amount,country,fields};
}

async function cordisAwards(read:Reader){
 const page=String(await read(horizon,html));
 const recent=[...new Set([...page.matchAll(/href="\/project\/id\/(\d+)"\s+class="c-card-search__title"/g)].map(match=>match[1]))].slice(0,sampleSize);
 if(recent.length<sampleSize)throw new Error("CORDIS programme sample is incomplete");
 const awards:ProgramAward[]=[];
 for(const [ids,funderId] of [[eicProjects,"eic-accelerator"],[recent,"horizon-europe"]] as const)
  for(const id of ids)awards.push(cordisAward(String(await read(cordisUrl(id),html)),id,funderId));
 return awards;
}

export async function refreshInternationalDeployments(name:OutcomeSource,read:Reader,at:string,run:string){
 const source=outcomeSources[name];
 const {version}=source;
 const awards=await cordisAwards(read);
 noteSource({found:awards.length});
 if(!awards.length)throw new Error("No joined programme awards returned");
 const writes:Statement[]=[evidenceSourceWrite(name,[source.market],true,version,source.rights)];
 const groups=new Map<string,{id:string;year:number;rows:ProgramAward[]}>();
 for(const award of awards){
  writes.push(evidenceObservationWrite({source:name,id:award.funderId+":"+award.id,url:award.url,observed:award.observed,
   fetchedAt:at,rights:source.rights,version,run,material:award}));
  const year=Number(award.observed?.slice(0,4)??0),key=award.funderId+":"+year;
  const group=groups.get(key)??{id:award.funderId,year,rows:[]};
  group.rows.push(award);groups.set(key,group);
 }
 writes.push({sql:"DELETE FROM funder_deployments WHERE source=?",args:[name]});
 for(const [id,[key,value]] of Object.entries(source.identifiers))
  writes.push({sql:"INSERT OR REPLACE INTO funder_identifiers VALUES (?,?,?,?)",args:[id,name,key,value]});
 for(const {id,year,rows} of groups.values()){
  const dates=rows.flatMap(row=>row.observed??[]).sort();
  const amounts=rows.flatMap(row=>row.amount??[]);
  const data={grants:rows.length,contracts:0,dated:dates.length,outlay:null,outlayRecords:0,
   obligationRecords:amounts.length,logAmount:amounts.reduce((total,amount)=>total+Math.log1p(amount),0),independent:0,
   url:rows[0].url,awardUrls:rows.map(row=>row.url),independentUrls:[]};
  const total=amounts.length?amounts.reduce((cents,amount)=>cents+Math.round(amount*100),0)/100:null;
  writes.push({sql:"INSERT INTO funder_deployments VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",args:[id,name,year,rows.length,
   source.currency,total,0,1,dates[0]??null,dates.at(-1)??null,at,JSON.stringify(data)]});
 }
 await (await db()).batch(writes);
}
