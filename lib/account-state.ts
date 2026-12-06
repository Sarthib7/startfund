import {analysisBalance} from "./analysis-allowance";
import {billingAccount,billingConfig} from "./billing-state";
import {db} from "./database";
import {plans} from "./plans";
import {usageIdentity} from "./usage";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});

export async function accountState(request:Request){
 const identity=await usageIdentity(request);
 if(!identity||identity.actor.startsWith("visitor:"))return json({error:"Sign in to read account state."},401);
 if(!identity.accountId)return json({error:"This endpoint requires a signed-in account."},403);
 const config=billingConfig();
 const account=config?await billingAccount(config.mode,identity.accountId):null;
 const plan=account?.plan??"Free";
 let subscription:null|{status:string;tier:string}=null;
 if(config&&account){
  const [row]=await (await db()).all(`SELECT status,tier FROM billing_subscriptions_v2
   WHERE stripe_mode=? AND customer=?
   ORDER BY (tier=? AND status IN ('active','trialing')) DESC,event_created DESC,id DESC LIMIT 1`,config.mode,account.customer,plan);
  if(row)subscription={status:String(row.status),tier:String(row.tier)};
 }
 return json({
  authenticated:true,
  plan,
  billing:{
   enabled:Boolean(config),
   customer:Boolean(account),
   issued:account?.issued??false,
   subscription,
  },
  analysis:await analysisBalance(identity.accountId,plan),
  limits:plans[plan],
 });
}
