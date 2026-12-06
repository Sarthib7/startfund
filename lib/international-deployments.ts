import {z} from "zod";
import {db,type Statement} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";
import {rights} from "./facts";
import type {Reader} from "./transport";

const cordis="https://cordis.europa.eu", ukri="https://gtr.ukri.org";
const innovateUk="12E03F45-B517-4D83-A182-3D142D1A471A";
const horizon=cordis+"/programme/id/HORIZON";
const eicProjects=["101217884","101248098","101247935"];
const ukriApi=ukri+"/gtr/api";
const sampleSize=3;
const html={headers:{accept:"text/html"}};
export const outcomeSources={
 "CORDIS program awards":{
  name:"CORDIS program awards",url:horizon,market:"EU",authoritative:true,rights:rights.CORDIS,budget:8,currency:"EUR",version:"program-awards-v1",
  identifiers:{"eic-accelerator":["funding_scheme","HORIZON-EIC-ACC"],"horizon-europe":["framework_programme","HORIZON"]},
 },
 "UKRI GtR program awards":{
  name:"UKRI GtR program awards",url:ukriApi+"/organisations/"+innovateUk+"/projects?s=10",market:"UK",authoritative:true,
  rights:rights["UKRI GtR"],budget:5,currency:"GBP",version:"program-awards-v2",
  identifiers:{"innovate-uk-competitions":["funder_organisation_id",innovateUk]},
 },
} as const;
export type OutcomeSource=keyof typeof outcomeSources;
type ProgramAward={id:string;funderId:string;url:string;observed:string|null;amount:number|null};

const validTimestamp=(at:number)=>Number.isFinite(at)&&at>0&&at<8.64e15;
const date=(value:string|undefined)=>{
 const at=Date.parse(value??"");
 return validTimestamp(at)?new Date(at).toISOString().slice(0,10):null;
};
const ukCalendar=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/London",year:"numeric",month:"2-digit",day:"2-digit"});
function ukriDate(at:number|null|undefined){
 if(at==null||!validTimestamp(at))return null;
 const parts=Object.fromEntries(ukCalendar.formatToParts(at).map(({type,value})=>[type,value]));
 return `${parts.year}-${parts.month}-${parts.day}`;
}
const positive=(n:number|null|undefined)=>typeof n==="number"&&Number.isFinite(n)&&n>0?n:null;
const projectUrl=(id:string)=>cordis+"/project/id/"+id;
const accord=/class="c-project-info__id">\s*Grant agreement ID:\s*(\d+)\s*</;
const eicScheme=/name=['"]DCSext\.w_pro_funding['"]\s+content=['"]HORIZON-EIC-ACC\s+-/;
const horizonBreadcrumb=/"item"\s*:\s*"https:\/\/cordis\.europa\.eu\/programme\/id\/HORIZON"/;
const euContribution=/class="c-project-info__eu">[\s\S]*?<\/div>\s*<\/div>\s*€\s*([\d \u00a0\u202f]+,\d{2})\s*<\/div>/;
const startDate=/>Start date<\/span>\s*(\d{1,2} [A-Za-z]+ \d{4})\s*</;

function cordisAward(body:string,id:string,funderId:"eic-accelerator"|"horizon-europe"):ProgramAward{
 if(accord.exec(body)?.[1]!==id||!horizonBreadcrumb.test(body)||(funderId==="eic-accelerator"&&!eicScheme.test(body)))
  throw new Error("CORDIS project does not match the requested award and programme");
 const published=euContribution.exec(body)?.[1];
 return {id,funderId,url:projectUrl(id),observed:date(startDate.exec(body)?.[1]),
  amount:published?positive(Number(published.replace(/\s/g,"").replace(",","."))):null};
}

async function cordisAwards(read:Reader){
 const page=String(await read(horizon,html));
 const recent=[...new Set([...page.matchAll(/href="\/project\/id\/(\d+)"\s+class="c-card-search__title"/g)].map(match=>match[1]))].slice(0,sampleSize);
 if(recent.length<sampleSize)throw new Error("CORDIS programme sample is incomplete");
 const awards:ProgramAward[]=[];
 for(const [ids,funderId] of [[eicProjects,"eic-accelerator"],[recent,"horizon-europe"]] as const)
  for(const id of ids)awards.push(cordisAward(String(await read(projectUrl(id),html)),id,funderId));
 return awards;
}

const uuidPattern="[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const uuid=new RegExp("^"+uuidPattern+"$","i");
const links=z.object({link:z.array(z.object({rel:z.string(),href:z.string()}))});
const projects=z.object({project:z.array(z.object({
 leadFunder:z.string().nullish(),links,identifiers:z.object({identifier:z.array(z.object({type:z.string(),value:z.string()}))}),
}))});
const fund=z.object({id:z.string().regex(uuid),links,start:z.number().nullish(),
 valuePounds:z.object({currencyCode:z.literal("GBP"),amount:z.number().nullish()}).nullish()});
function gtrId(url:string,type:"organisations"|"funds"){
 return new RegExp("^https?://gtr\\.ukri\\.org/gtr/api/"+type+"/("+uuidPattern+")$","i").exec(url)?.[1].toUpperCase();
}

async function ukriAwards(read:Reader){
 const {project}=projects.parse(await read(outcomeSources["UKRI GtR program awards"].url));
 const selected=new Map<string,string>();
 for(const row of project){
  if(row.leadFunder!=="Innovate UK")continue;
  const ref=row.identifiers.identifier.find(item=>item.type==="RCUK")?.value;
  const id=gtrId(row.links.link.find(item=>item.rel==="FUND")?.href??"","funds");
  if(ref&&id&&!selected.has(id))selected.set(id,ref);
  if(selected.size===sampleSize)break;
 }
 const awards:ProgramAward[]=[];
 for(const [id,ref] of selected){
  const award=fund.parse(await read(ukriApi+"/funds/"+id));
  if(award.id.toUpperCase()!==id||award.links.link.filter(item=>item.rel==="FUNDER").length!==1||
   !award.links.link.some(item=>item.rel==="FUNDER"&&gtrId(item.href,"organisations")===innovateUk))continue;
  awards.push({id,funderId:"innovate-uk-competitions",url:ukri+"/projects?ref="+encodeURIComponent(ref),
   observed:ukriDate(award.start),amount:positive(award.valuePounds?.amount)});
 }
 return awards;
}

export async function refreshInternationalDeployments(name:OutcomeSource,read:Reader,at:string,run:string){
 const source=outcomeSources[name];
 const {version}=source;
 const awards=await (name==="CORDIS program awards"?cordisAwards(read):ukriAwards(read));
 if(!awards.length)throw new Error("No joined programme awards returned");
 const writes:Statement[]=[evidenceSourceWrite(name,[source.market==="UK"?"GB":source.market],true,version,source.rights)];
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
