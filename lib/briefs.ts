import {z} from "zod";
import {db,type Statement} from "./database";
import {listingStatus,type Opportunity} from "./domain";
import {generateStructured,isModelConfigured,resolveModel} from "./model";

export type BriefTarget={id:string;source:string;programId:string|null;title:string;item:Opportunity};
export type Brief={summary:string;whyRelevant:string;nextAction:string;deadlineNote:string};
const briefSchema=z.object({summary:z.string(),whyRelevant:z.string(),nextAction:z.string(),deadlineNote:z.string()});
export type BriefGenerate=(target:BriefTarget)=>Promise<Brief>;
export type BriefDeps={selectTargets?:(limit:number,now:string)=>Promise<BriefTarget[]>;generate?:BriefGenerate;now?:()=>number;limit?:number};

// Open opportunities not yet in funding_briefs (LEFT JOIN ... IS NULL), capped, in a
// deterministic order so repeat runs pick up where the last one stopped.
export async function selectBriefTargets(limit:number,now:string):Promise<BriefTarget[]>{
 const store=await db();
 const rows=await store.all("SELECT o.id,o.source,o.program_id,o.data FROM opportunities o LEFT JOIN funding_briefs b ON b.id=o.id AND b.source=o.source WHERE b.id IS NULL ORDER BY o.source,o.id");
 const targets:BriefTarget[]=[];
 for(const row of rows){
  const item=JSON.parse(String(row.data)) as Opportunity;
  if(!["Open","Rolling","Late applications"].includes(listingStatus(item,now)))continue;
  targets.push({id:String(row.id),source:String(row.source),programId:row.program_id==null?null:String(row.program_id),title:item.title,item});
  if(targets.length>=limit)break;
 }
 return targets;
}

export async function generateBrief(target:BriefTarget):Promise<Brief>{
 const o=target.item;
 const amount=o.amount!=null?`${o.amount} ${o.currency}`:"not listed";
 const prompt=[
  "Write a concise funding brief for this opportunity.",
  `Title: ${o.title}`,
  `Source: ${o.source}`,
  `Deadline: ${o.deadline??"none listed"}`,
  `Amount: ${amount}`,
  `Summary: ${o.description??o.eligibility??"(none provided)"}`,
  "Return JSON: summary (2-3 sentences), whyRelevant (who should apply and why), nextAction (one concrete next step), deadlineNote (timing or urgency).",
 ].join("\n");
 return generateStructured({schema:briefSchema,prompt,system:"You are a startup funding analyst. Be specific, factual, and concise; do not invent amounts or dates.",signal:AbortSignal.timeout(30000)});
}

// Draft-only: generates a brief per selected target and stores it. Graceful when the
// model is unconfigured (returns skipped, never throws) so the cron group never fails.
export async function runFundingBriefs(deps:BriefDeps={}):Promise<{briefed:number;skipped?:string}>{
 if(!isModelConfigured())return {briefed:0,skipped:"model not configured"};
 const now=deps.now??Date.now,limit=deps.limit??5;
 const nowIso=new Date(now()).toISOString();
 const selectTargets=deps.selectTargets??selectBriefTargets,generate=deps.generate??generateBrief;
 const targets=await selectTargets(limit,nowIso);
 if(!targets.length)return {briefed:0};
 const resolved=resolveModel(),modelId=resolved&&typeof resolved!=="string"?resolved.modelId:"unknown";
 const writes:Statement[]=[];
 for(const target of targets){
  try{
   const brief=await generate(target);
   writes.push({sql:"INSERT INTO funding_briefs (id,source,programId,title,brief,model,createdAt) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id,source) DO UPDATE SET brief=excluded.brief,model=excluded.model,createdAt=excluded.createdAt",args:[target.id,target.source,target.programId,target.title,JSON.stringify(brief),modelId,nowIso]});
  }catch(error){console.warn("Funding brief failed",target.id,error instanceof Error?error.message:String(error));}
 }
 if(writes.length){const store=await db();await store.batch(writes);}
 return {briefed:writes.length};
}
