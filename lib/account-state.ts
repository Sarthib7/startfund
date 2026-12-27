import {analysisBalance} from "./analysis-allowance";
import {billingAccount,billingConfig,billingConfigFor,type StripeMode} from "./billing-state";
import {db} from "./database";
import {paidPrices,plans,productLimits,type Plan} from "./plans";
import {listProducts} from "./products";
import {usageIdentity} from "./usage";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});

// Structural view of billingConfig()'s result; billing-state owns the value.
type BillingConfigState={mode:StripeMode;prices:{Pro:string;Premium:string|undefined}}|null;
type AccountBilling={accountId:string;config:BillingConfigState;
 account:{customer:string;plan:Plan;issued:boolean}|null;plan:Plan;
 subscription:{status:string;tier:string}|null};

async function accountBilling(request:Request):Promise<{error:Response}|AccountBilling>{
 const identity=await usageIdentity(request);
 if(!identity||identity.actor.startsWith("visitor:"))return {error:json({error:"Sign in to read account state."},401)};
 if(!identity.accountId)return {error:json({error:"This endpoint requires a signed-in account."},403)};
 const config=await billingConfigFor(billingConfig(),identity.accountId);
 const account=config?await billingAccount(config.mode,identity.accountId):null;
 const plan=account?.plan??"Free";
 let subscription:null|{status:string;tier:string}=null;
 if(config&&account){
  const [row]=await (await db()).all(`SELECT status,tier FROM billing_subscriptions_v2
   WHERE stripe_mode=? AND customer=?
   ORDER BY (tier=? AND status IN ('active','trialing')) DESC,event_created DESC,id DESC LIMIT 1`,config.mode,account.customer,plan);
  if(row)subscription={status:String(row.status),tier:String(row.tier)};
 }
 return {accountId:identity.accountId,config,account,plan,subscription};
}

export async function accountState(request:Request){
 const state=await accountBilling(request);
 if("error" in state)return state.error;
 return json({
  authenticated:true,
  plan:state.plan,
  billing:{
   enabled:Boolean(state.config),
   customer:Boolean(state.account),
   issued:state.account?.issued??false,
   subscription:state.subscription,
  },
  analysis:await analysisBalance(state.accountId,state.plan),
  limits:plans[state.plan],
  products:{saved:(await listProducts(state.accountId)).length,limit:productLimits[state.plan]},
 });
}

export async function billingStatus(request:Request){
 const state=await accountBilling(request);
 if("error" in state)return state.error;
 const premiumEnabled=Boolean(state.config?.prices.Premium);
 return json({
  plan:state.plan,
  subscription:state.subscription,
  customer:Boolean(state.account),
  issued:state.account?.issued??false,
  prices:{Pro:paidPrices.Pro,Premium:premiumEnabled?paidPrices.Premium:null},
  premiumEnabled,
  enabled:Boolean(state.config),
 });
}
