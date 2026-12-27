import {decodeXML} from "entities";
import {z} from "zod";
import {db} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";
import type {crawl as crawlSource,Runtime} from "./scheduled-crawlers";
import {SourceHttpError} from "./transport";

// Money investors raised for their own funds, from the Form D notices they file with the US SEC.
// It is what a fund can invest, never what it invested.
export const fundFilingSource="SEC Form D";
export type FundEntity={cik:number;funderId:string;atLeast?:true};
const of=(funderId:string,...ciks:number[]):FundEntity[]=>ciks.map(cik=>({cik,funderId}));
// Read by a person on 2026-12-27: name, address and general partner of every filing belong to the firm, and it
// is a fund for many companies. Left out: single-deal vehicles, feeder and AngelList funds, and funds that other
// funds here may have paid into. A new fund has to be added by hand.
export const fundEntities:readonly FundEntity[]=[
 ...of("yc",1904166,2018782,2018779,2131827,2043687),
 ...of("techstars",1594582,1817738,1926854,1904216,1883526,2128109,1738070,1834939,1926852,2058973),
 ...of("antler",1800408,1874836,2004930,2004931,1950907),
 // 1588078 and 1652541 already include the money of their sister funds III-A and IV-A, so those are not listed.
 ...of("500-global",1492561,1499318,1546669,1546670,1588078,1652541,1940863,1889715,1563685,1682134,1667974,1657603,1769075,1667852,1791273,2116408),
 {cik:1773202,funderId:"500-global",atLeast:true}, // the filing counts limited partners only
 {cik:1759587,funderId:"entrepreneur-first",atLeast:true}, // more was sold outside the US offering
 ...of("entrepreneur-first",1684994),
 ...of("sosv",1735820,1753921,1900013,1935860,1753934,1891953,2074687,2012879,2107572,1924828),
 ...of("plug-and-play",1951381),
 ...of("benchmark",1808559),
 ...of("lightspeed",2044418,2044377,2044417,1667980),
 ...of("kleiner-perkins",2115014,2027881,2114651,2027882,2114646),
 ...of("pear",1870188,1667210,2094186),
 ...of("qed",1800847),
 ...of("ribbit",1851162,1937574,2107959,2170013,2170478),
 ...of("northzone",1806667),
 ...of("index-ventures",1871164,1808238,1871162),
];

const archive="https://www.sec.gov/Archives/edgar/data", version="form-d-v1";
const rights="US federal government filing; source attribution";
// Ten funds a day reads each one about weekly. While the list fills up, the requests run out first.
const requests=15, entitiesPerRun=10, documentsPerEntity=8, budgetMs=45000, hour=3600000;

const day=z.iso.date();
const dollars=z.string().regex(/^\d{1,15}$/).transform(Number);
export const fundFiling=z.object({cik:z.number(),name:z.string().min(1).max(200),form:z.enum(["D","D/A"]),accession:z.string().regex(/^\d{18}$/),filed:day,
 firstSale:day.nullable(),offered:z.number().nullable(),sold:z.number()});
export type FundFiling=z.infer<typeof fundFiling>;
// null: another kind of filing. Only the fund's own fields are read, never the people named in the notice.
export function parseFormD(xml:string,cik:number,accession:string,filed:string):FundFiling|null{
 const field=(path:string)=>{
  let part:string|undefined=xml;
  for(const tag of path.split("/"))part=part?.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`))?.[1];
  return part===undefined?"":decodeXML(part).trim();
 };
 const form=field("submissionType");
 if(form!=="D"&&form!=="D/A")return null;
 if(Number(field("primaryIssuer/cik"))!==cik)throw new Error("Form D belongs to another issuer");
 const offered=field("offeringSalesAmounts/totalOfferingAmount");
 return fundFiling.parse({cik,name:field("primaryIssuer/entityName"),form,accession,filed,firstSale:field("dateOfFirstSale/value")||null,
  offered:offered==="Indefinite"?null:dollars.parse(offered),sold:dollars.parse(field("offeringSalesAmounts/totalAmountSold"))});
}

const folders=z.object({directory:z.object({item:z.array(z.object({name:z.string(),"last-modified":z.string()}))})});
const position=z.object({next:z.number(),seen:z.record(z.string(),z.string())});
type Position=z.infer<typeof position>;
const resume=(watermark:string|null):Position=>{
 try{return position.parse(JSON.parse(watermark??""));}catch{return {next:0,seen:{}};}
};
export async function runFundFilings(crawl:typeof crawlSource,runtime:Runtime={},entities=fundEntities):Promise<Record<string,string>>{
 // The SEC asks every automated reader for a contact address and refuses requests without one.
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(process.env.RADAR_SOURCE_CONTACT??""))return {[fundFilingSource]:"contact_missing"};
 const now=runtime.now??Date.now,started=now(),store=await db();
 const source={name:fundFilingSource,url:archive,market:"US",authoritative:true,rights};
 const status=await crawl(source,requests,async(get,at,watermark,run)=>{
  const state=resume(watermark);
  let left=requests-1; // robots.txt is the first request
  const read=(path:string,accept:string)=>{left--;return get(`${archive}/${path}`,{headers:{accept}});};
  const save=(next:number)=>store.run(`INSERT INTO crawler_state VALUES (?,0,NULL,?) ON CONFLICT(source) DO UPDATE SET watermark=excluded.watermark`,
   fundFilingSource,JSON.stringify({...state,next}));
  await store.batch([evidenceSourceWrite(fundFilingSource,["US"],true,version,rights)]);
  for(let done=0;done<Math.min(entitiesPerRun,entities.length)&&left>1&&now()-started<budgetMs;done++){
   const index=state.next%entities.length,{cik}=entities[index];
   // Saved before reading, so a fund that fails is passed over until its next turn instead of stopping the list.
   await save((index+1)%entities.length);
   const listed=folders.parse(await read(`${cik}/index.json`,"application/json")).directory.item.filter(row=>/^\d{18}$/.test(row.name));
   const known=listed.findIndex(row=>row.name===state.seen[cik]);
   const fresh=(known<0?listed:listed.slice(0,known)).slice(0,documentsPerEntity);
   let filing:FundFiling|null=null,unread=false;
   for(const {name,"last-modified":modified} of fresh){
    if(left<=0||now()-started>=budgetMs){unread=true;break;}
    try{filing=parseFormD(String(await read(`${cik}/${name}/primary_doc.xml`,"application/xml")),cik,name,modified.slice(0,10));}
    catch(error){if(!(error instanceof SourceHttpError&&[404,410].includes(error.status)))throw error;}
    if(filing)break;
   }
   if(unread)return JSON.stringify(state); // the same fund comes first tomorrow
   if(filing)await store.batch([evidenceObservationWrite({source:fundFilingSource,id:String(cik),url:`${archive}/${cik}/${filing.accession}/xslFormDX01/primary_doc.xml`,
    observed:filing.filed,fetchedAt:at,rights,version,run,material:filing})]);
   else if(known<0)console.warn(fundFilingSource,cik,"no Form D among its newest filings");
   if(listed.length)state.seen[cik]=listed[0].name;
   state.next=(index+1)%entities.length;
  }
  return JSON.stringify(state);
 },runtime,{keepRaw:false,every:20*hour,refusedRest:7*24*hour}).catch(()=>"error");
 if(!["ok","not_due"].includes(status))console.warn(fundFilingSource,status);
 return {[fundFilingSource]:status};
}
