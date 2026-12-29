import {createHash} from "node:crypto";
import {db} from "./database";

// Privacy-respecting product analytics. Default is a no-op. Enable with
// ANALYTICS_ENABLED=1 and POSTHOG_KEY (optional POSTHOG_HOST, default EU cloud).
// Never send email or raw account ids — only a stable hash.

export const analyticsEvents=[
 "signup",
 "activation_report",
 "activation_mcp",
 "checkout_started",
 "subscription_created",
 "subscription_canceled",
 "payment_failed",
 "dispute_opened",
] as const;
export type AnalyticsEvent=(typeof analyticsEvents)[number];

export type TrackProps=Record<string,string|number|boolean|null|undefined>;

export function analyticsEnabled(){
 return process.env.ANALYTICS_ENABLED==="1"&&Boolean(process.env.POSTHOG_KEY?.trim());
}

export function analyticsDistinctId(accountOrActor:string){
 return createHash("sha256").update(`startfund:${accountOrActor}`).digest("hex").slice(0,32);
}

function host(){
 const configured=process.env.POSTHOG_HOST?.trim();
 if(configured)return configured.replace(/\/$/,"");
 // EU cloud by default (owner in Berlin / EU users).
 return "https://eu.i.posthog.com";
}

export async function track(event:AnalyticsEvent,distinctId:string,properties:TrackProps={}){
 if(!analyticsEnabled())return;
 const key=process.env.POSTHOG_KEY!.trim();
 try{
  const response=await fetch(`${host()}/capture/`,{
   method:"POST",
   signal:AbortSignal.timeout(4000),
   headers:{"content-type":"application/json"},
   body:JSON.stringify({
    api_key:key,
    event,
    distinct_id:distinctId,
    properties:{...properties,$lib:"startfund-server",$lib_version:"0.1.0"},
   }),
  });
  if(!response.ok)console.error("Analytics capture failed",response.status);
 }catch(error){
  console.error("Analytics capture failed",error instanceof Error?error.message:String(error));
 }
}

export function trackSafe(event:AnalyticsEvent,distinctId:string,properties:TrackProps={}){
 void track(event,distinctId,properties);
}

export async function trackActivationOnce(
 kind:"activation_report"|"activation_mcp",
 actor:string,
 endpointMatch:string,
){
 try{
  const like=kind==="activation_mcp"?"mcp:%":endpointMatch;
  const rows=await (await db()).all(
   kind==="activation_mcp"
    ?"SELECT COALESCE(SUM(count),0) AS n FROM usage_daily WHERE actor=? AND endpoint LIKE ?"
    :"SELECT COALESCE(SUM(count),0) AS n FROM usage_daily WHERE actor=? AND endpoint=?",
   actor,like,
  );
  if(Number(rows[0]?.n)!==1)return;
  trackSafe(kind,analyticsDistinctId(actor),{endpoint:endpointMatch});
 }catch(error){
  console.error("Analytics activation check failed",error instanceof Error?error.message:String(error));
 }
}
