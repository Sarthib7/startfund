import { radarProfileId } from "../../../lib/accounts";
import { cancelPendingSubscription, confirmSubscription, digestSubscription, unsubscribeDigest } from "../../../lib/store";
import { usageIdentity } from "../../../lib/usage";

const tokenPattern=/^[a-f0-9]{64}$/;
function linkAction(request:Request) {
  const {searchParams}=new URL(request.url);
  const mode=searchParams.get("mode"), token=searchParams.get("token")??"";
  return (mode==="confirm" || mode==="unsubscribe") && tokenPattern.test(token) ? {mode,token} : null;
}
function page(message:string,button?:string) {
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Startfund digest</title><main><h1>${message}</h1>${button ? `<form method="post"><button>${button}</button></form>` : '<a href="/">Back to Startfund</a>'}</main></html>`,
    {headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","referrer-policy":"no-referrer"}});
}
export async function GET(request:Request) {
  const action=linkAction(request);
  if (action) return action.mode==="confirm" ? page("Confirm your weekly digest subscription","Confirm subscription") :
    page("Unsubscribe from the weekly digest","Unsubscribe");
  const identity=await usageIdentity(request);
  const eligible=Boolean(identity?.accountId&&identity.plan==="Premium");
  const profile=radarProfileId(request.headers,identity?.accountId);
  const pending=profile&&await digestSubscription(profile)==="pending";
  return Response.json({eligible,available:false,...(pending?{pending:true}:{})},{headers:{"cache-control":"no-store"}});
}
export async function POST(request:Request) {
  if (request.headers.get("sec-fetch-site")==="cross-site") return new Response(null,{status:403});
  const action=linkAction(request);
  if (action) {
    if (action.mode==="confirm") return page(await confirmSubscription(action.token) ? "You’re subscribed to the weekly digest." : "This confirmation link has expired or was already used.");
    return page(await unsubscribeDigest(action.token) ? "You’re unsubscribed." : "This subscription is no longer active.");
  }
  if (!request.headers.get("content-type")?.startsWith("application/json")) return new Response(null,{status:415});
  const identity=await usageIdentity(request);
  const input=await request.json().catch(()=>null);
  const profile=radarProfileId(request.headers,identity?.accountId);
  if (input?.action==="unsubscribe"&&profile) {
    if (!await cancelPendingSubscription(profile))
      return Response.json({error:"This request is no longer pending."},{status:409});
    return Response.json({state:"off"});
  }
  if(!identity?.accountId||identity.plan!=="Premium")return Response.json({error:"Premium is required for newsletters and funding alerts."},{status:403});
  return Response.json({error:"Newsletter and alert delivery is not available yet."},{status:503});
}
