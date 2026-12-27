import {randomUUID} from "node:crypto";
import {db} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";
import {publishedFigures,type FigureBound,type FigureKind,type PublishedFigure} from "./published-figures";

export const factSource="Published figures";
const version="published-figures-v1", rights="Facts and one short quote, with a link to the organisation's own page or press release";
const slug=(value:string)=>value.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export const figureId=({funderId,kind,place}:PublishedFigure)=>["figure",funderId,kind,...(place?[slug(place)]:[])].join("-");

const fields={record_id:"o.record_id",funder_id:"$.funderId",kind:"$.kind",amount_minor:"$.amount",amount_max_minor:"$.amountMax",currency:"$.currency",count:"$.count",
 bound:"$.bound",place:"$.place",note:"$.note",quote:"$.quote",as_of:"$.asOf",checked:"$.checked",source:"o.source",url:"o.url",observation_seq:"o.seq"};
const value=(path:string)=>path.startsWith("o.")?path:path.startsWith("$.amount")?`CAST(round(json_extract(o.data,'${path}')*100) AS INTEGER)`:`json_extract(o.data,'${path}')`;
// Stores the hand-read figures as evidence, then rebuilds funder_facts and its countries from it. Unchanged figures add no new evidence.
export async function publishFigures(figures:readonly PublishedFigure[]=publishedFigures){
 const store=await db(),run=randomUUID(),ids=figures.map(figureId);
 if(new Set(ids).size!==ids.length)throw new Error("Two published figures share an id");
 await store.batch([evidenceSourceWrite(factSource,["Global"],true,version,rights),
  ...figures.map((figure,i)=>evidenceObservationWrite({source:factSource,id:ids[i],url:figure.url,observed:figure.asOf??figure.checked,
   fetchedAt:figure.checked+"T00:00:00.000Z",rights,version,run,material:{...figure,bound:figure.bound??"exact"}})),
  {sql:"DELETE FROM funder_fact_countries"},
  {sql:"DELETE FROM funder_facts"},
  {sql:`INSERT INTO funder_facts(${Object.keys(fields)}) SELECT ${Object.values(fields).map(value)} FROM evidence_observations o
   WHERE o.source=? AND o.record_id IN (SELECT value FROM json_each(?))
    AND NOT EXISTS (SELECT 1 FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id AND p.seq>o.seq)`,args:[factSource,JSON.stringify(ids)]},
  {sql:`INSERT INTO funder_fact_countries SELECT f.record_id,c.value FROM funder_facts f JOIN evidence_observations o ON o.seq=f.observation_seq,
   json_each(o.data,'$.countries') c`}]);
 return figures.length;
}
// The runner's form: one status, so a failure is journalled and the other funder jobs go on.
export const runPublishedFigures=()=>publishFigures().then(()=>({[factSource]:"ok"}),error=>{
 console.warn("Published figures",error instanceof Error?error.message:"error");
 return {[factSource]:"error"};
});

// amount and amountMax are in major units. checked is the day a person read the page, asOf the date the page gives.
export type FunderFact={kind:FigureKind;amount:number|null;amountMax:number|null;currency:string|null;count:number|null;bound:FigureBound;
 place:string|null;note:string|null;quote:string;asOf:string|null;checked:string;source:string;url:string};
export async function funderFacts(funderId:string):Promise<FunderFact[]>{
 const rows=await (await db()).all("SELECT * FROM funder_facts WHERE funder_id=? ORDER BY observation_seq",funderId);
 const major=(amount:unknown)=>amount===null?null:Number(amount)/100;
 return rows.map(row=>({kind:row.kind,amount:major(row.amount_minor),amountMax:major(row.amount_max_minor),currency:row.currency,count:row.count,bound:row.bound,
  place:row.place,note:row.note,quote:row.quote,asOf:row.as_of,checked:row.checked,source:row.source,url:row.url}) as FunderFact);
}
