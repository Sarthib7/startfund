import {z} from "zod";

// Strict shapes shared by the browser link render job and the database ingest job. Kept free of
// database imports so the render job never loads DB code.
export const maxLinkTargets=20;

export function httpsUrl(value:string){
 try{
  const url=new URL(value);
  return url.protocol==="https:"&&!url.username&&!url.password&&value.length<=300;
 }catch{return false;}
}
const urlSchema=z.string().max(300).refine(httpsUrl,"Invalid link URL");
const quoteSchema=z.string().min(1).max(500);

export const linkTargetListSchema=z.strictObject({
 version:z.literal(1),
 targets:z.array(z.strictObject({url:urlSchema,quote:quoteSchema.nullable()})).max(maxLinkTargets),
}).superRefine((value,ctx)=>{
 const seen=new Set<string>();
 for(const [index,target] of value.targets.entries()){
  if(seen.has(target.url))ctx.addIssue({code:"custom",path:["targets",index,"url"],message:"Duplicate target URL"});
  seen.add(target.url);
 }
});
export type LinkTargetList=z.infer<typeof linkTargetListSchema>;
export type LinkRenderTarget=LinkTargetList["targets"][number];
export function parseLinkTargetList(input:unknown):LinkTargetList{
 const parsed=linkTargetListSchema.safeParse(input);
 if(!parsed.success)throw new Error("Invalid link target list");
 return parsed.data;
}

export const linkRenderArtifactSchema=z.strictObject({
 version:z.literal(1),
 kind:z.literal("link-checks"),
 engine:z.string().regex(/^[a-z]{1,20}$/),
 checks:z.array(z.strictObject({
  url:urlSchema,
  fetchedAt:z.iso.datetime(),
  status:z.number().int().min(100).max(599).nullable(),
  quoteState:z.enum(["found","missing"]).nullable(),
 })).max(maxLinkTargets).superRefine((checks,ctx)=>{
  const seen=new Set<string>();
  for(const [index,check] of checks.entries()){
   if(seen.has(check.url))ctx.addIssue({code:"custom",path:[index,"url"],message:"Duplicate check URL"});
   seen.add(check.url);
  }
 }),
 errors:z.array(z.strictObject({url:urlSchema,error:z.string().max(300)})).max(maxLinkTargets),
});
export type LinkRenderArtifact=z.infer<typeof linkRenderArtifactSchema>;
export function parseLinkRenderArtifact(input:unknown):LinkRenderArtifact{
 const parsed=linkRenderArtifactSchema.safeParse(input);
 if(!parsed.success)throw new Error("Invalid link render artifact");
 return parsed.data;
}
