import { randomUUID } from "node:crypto";
import { z } from "zod";
import { db } from "./database";
import type { Opportunity } from "./domain";

export const communitySource="Community-submitted · reviewed";
export const suggestionSchema=z.object({
 type:z.enum(["Accelerator","VC","Grant","Other"]),
 name:z.string().trim().min(1).max(120),
  url:z.string().max(500).refine(value=>{
  if(/[\s\u0000-\u001f\u007f()<>\[\]\\"'`]/.test(value))return false;
  try{
   const url=new URL(value);
   return url.protocol==="https:"&&!url.username&&!url.password;
  }catch{
   return false;
  }
 },"Use a plain HTTPS URL without credentials, spaces, control characters or markdown characters.").pipe(z.url({protocol:/^https$/,hostname:z.regexes.domain})),
 region:z.enum(["Global","US","EU","DE","UK"]),
 deadline:z.union([z.iso.date(),z.literal("")]),
 amount:z.number().positive().max(1_000_000_000_000).nullable(),
 currency:z.enum(["USD","EUR","GBP","INR","AUD","SGD"]),
 description:z.string().trim().min(1).max(600),
 email:z.union([z.email().max(254),z.literal("")]).optional(),
});

type Suggestion=z.infer<typeof suggestionSchema>;
export async function submitSuggestion(input:Suggestion){
 await (await db()).run("INSERT INTO opportunity_suggestions(id,status,created,data) VALUES (?,'pending',?,?)",
  randomUUID(),new Date().toISOString(),JSON.stringify(input));
}

export async function submitEvidenceCandidate(observationSeq:number,requestAutoApproval=false,dedupeUrl=false){
 const store=await db();
 const [row]=await store.all(`SELECT o.data,s.authoritative FROM evidence_observations o
  JOIN evidence_sources s ON s.name=o.source WHERE o.seq=?`,observationSeq);
 if(!row)return null;
 const item=JSON.parse(String(row.data)) as Opportunity;
 const result=suggestionSchema.safeParse({type:item.kind,name:item.title,url:item.url,region:item.region,
  deadline:item.deadline?.slice(0,10)??"",amount:item.amount,currency:item.currency,description:item.description?.slice(0,600)??item.title});
 if(!result.success)return null;
 const approved=requestAutoApproval&&Number(row.authoritative)===1;
 const id="evidence-"+observationSeq, at=new Date().toISOString();
 const canonical="rtrim(substr(url,1,min(instr(url||'?','?'),instr(url||'#','#'))-1),'/')";
 await store.batch([
  {sql:`INSERT OR IGNORE INTO opportunity_suggestions(id,status,created,reviewed,data) SELECT ?,?,?,?,?
   WHERE ?=0 OR NOT EXISTS(
    SELECT 1 FROM (
     SELECT json_extract(data,'$.url') AS url FROM opportunity_suggestions
     UNION ALL SELECT json_extract(data,'$.url') FROM opportunities
    ) WHERE ${canonical}=rtrim(?,'/')
   )`,
   args:[id,approved?"approved":"pending",at,approved?at:null,JSON.stringify(result.data),Number(dedupeUrl),item.url]},
  {sql:"INSERT OR IGNORE INTO evidence_candidates(suggestion_id,observation_seq) SELECT ?,? WHERE EXISTS(SELECT 1 FROM opportunity_suggestions WHERE id=?)",args:[id,observationSeq,id]},
 ]);
 return (await store.all("SELECT 1 FROM evidence_candidates WHERE suggestion_id=?",id)).length?id:null;
}

export async function pendingSuggestions(){
 const rows=await (await db()).all("SELECT id,data FROM opportunity_suggestions WHERE status='pending' ORDER BY created,id LIMIT 50");
 return rows.map(row=>({id:String(row.id),...JSON.parse(String(row.data)) as Suggestion}));
}

export async function reviewSuggestion(id:string,decision:"approved"|"rejected"){
 return (await (await db()).run("UPDATE opportunity_suggestions SET status=?,reviewed=? WHERE id=? AND status='pending'",
  decision,new Date().toISOString(),id))>0;
}

export async function approvedOpportunities():Promise<Opportunity[]>{
 const rows=await (await db()).all(`SELECT s.id,s.reviewed,s.data,o.data AS evidence FROM opportunity_suggestions s
  LEFT JOIN evidence_candidates c ON c.suggestion_id=s.id LEFT JOIN evidence_observations o ON o.seq=c.observation_seq
  WHERE s.status='approved' ORDER BY s.created,s.id`);
 return rows.map(row=>{
  if(row.evidence)return {...JSON.parse(String(row.evidence)) as Opportunity,fetchedAt:String(row.reviewed)};
  const {name,type,url,region,deadline,amount,currency,description}=JSON.parse(String(row.data)) as Suggestion;
  return {id:"community-"+row.id,title:name,source:communitySource,url,kind:type==="Other"?"Growth":type,region,
   deadline:deadline||null,status:deadline?"Open":"Program link",amount,currency,description,eligibility:null,fetchedAt:String(row.reviewed)};
 });
}

export async function communityRevision(){
 const [row]=await (await db()).all("SELECT count(*) AS n FROM opportunity_suggestions WHERE status='approved'");
 return Number(row.n);
}
