import {createHash} from "node:crypto";
import Stripe from "stripe";
import {readAccount,validAccountOrigin} from "./accounts";
import {alertBillingTeam} from "./billing-alerts";
import {
 acceptedEuWithdrawalConsent,attachConsentCheckoutSession,
 latestConsentForAccount,recordEuWithdrawalConsent,sendSubscriptionContractEmail,
} from "./billing-consent";
import {
 assertConsumerRequestRateLimit,consumeCancelUndoToken,flagOwnerConsumerRequest,
 issueCancelUndoToken,issueCheckoutConsentToken,recordConsumerRequest,
 sendCancelReceiptEmail,sendWithdrawReceiptEmail,verifyCheckoutConsentToken,
} from "./billing-consumer-requests";
import {
 billingAccount,billingConfig,billingConfigFor,billingEventSeen,billingOwner,billingTestConfig,
 claimProKey,hasBillingSubscription,recordBillingEvent,rememberBillingCustomer,restorableTestCustomer,restoreTestSubscription,
 billingDisputeAlreadyApplied,
 recordBillingDispute,
} from "./billing-state";
import {BillingSetupError,PaymentsNotReadyError,billingTrouble,billingTroubleReply,logBillingError,type BillingTrouble} from "./billing-errors";
import {paymentsReady} from "./billing-readiness";
import {db} from "./database";
import {alertPaidSubscription} from "./telegram";
import {paidPrices,type PaidPlan,type Plan} from "./plans";
import {legacyOwnerVisitor,withUsage} from "./usage";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
const invalid=()=>json({error:"Invalid billing request."},403);
const opensStripe=(action:string)=>action==="checkout"||action==="checkout-consent"||action==="portal"||action==="cancel-undo";
function trouble(kind:BillingTrouble,action:string){
 const {error,status}=billingTroubleReply(kind,opensStripe(action));
 return json({error},status);
}
const notSold=(plan:PaidPlan)=>json({error:`${plan} isn’t available on this site yet. Nothing was charged.`},503);
const stripeId=(object:string|{id:string}|null|undefined)=>typeof object==="string"?object:object?.id;
const canCheckout=(status:string)=>status==="canceled"||status==="incomplete_expired";
// A scanner hammering the webhook with bad signatures must not flood the error
// tracker: warn on every rejection, but capture at most one report per minute.
const invalidSignatureWindowMs=60_000;
let lastInvalidSignatureAt=0;
async function reportInvalidSignature(message:string){
 console.warn(message);
 const now=Date.now();
 if(now-lastInvalidSignatureAt<invalidSignatureWindowMs)return;
 lastInvalidSignatureAt=now;
 const {captureMessage}=await import("./monitoring");
 captureMessage(message,{tags:{area:"billing_webhook"}});
}
const clientIp=(request:Request)=>request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
 ||request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim()
 ||request.headers.get("cf-connecting-ip")?.trim()||null;
// Short, stable digest of every value an idempotency key must track: a retry with the
// same inputs gets the same key, but changing any of them (plan, origin, the signed-up
// email) must get a fresh one, or Stripe refuses it as a replay with different parameters (#284).
const idemHash=(...parts:string[])=>createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0,16);
type Config=NonNullable<ReturnType<typeof billingConfig>>;
type BrowserAction="checkout"|"checkout-consent"|"confirm"|"portal"|"restore"|"claim"|"cancel"|"cancel-undo"|"withdraw";

// Browsers and resolvers keep every *.localhost name on this machine.
const loopback=(host:string)=>["localhost","127.0.0.1","[::1]"].includes(host)||host.endsWith(".localhost");
function resolveOrigin(request:Request,browserOrigin:string|null){
 const configured=browserOrigin || process.env.RADAR_PUBLIC_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL?`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`:request.url);
 const url=URL.parse(configured);
 if(!url||url.protocol!=="https:"&&!(url.protocol==="http:"&&loopback(url.hostname)))throw new BillingSetupError("Invalid billing origin");
 return url.origin;
}
function siteOrigin(request:Request){return resolveOrigin(request,request.headers.get("origin"));}
// Agent callers must not steer return URLs through a request header. Unlike
// the browser path, an unconfigured deployment fails closed here instead of
// falling back to the request URL (whose host an attacker controls).
function agentSiteOrigin(){
 const configured=process.env.RADAR_PUBLIC_ORIGIN||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL?`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`:null);
 if(!configured)throw new BillingSetupError("Billing origin is not configured");
 return resolveOrigin(new Request(configured),null);
}

async function accountEmail(accountId:string){
 const [row]=await (await db()).all("SELECT email FROM auth_user WHERE id=?",accountId);
 return row?String(row.email):null;
}

function checkoutUrl({url}:{url:string|null}){
 if(!url)throw new Error("Stripe returned no checkout URL");
 return json({url});
}

async function checkoutCore(
 stripe:Stripe,config:Config,input:{plan?:unknown;euWithdrawalConsent?:unknown}|null,
 id:string,email:string,originOf:()=>string,request?:Request,
){
 if(!(await paymentsReady(config,stripe)))throw new PaymentsNotReadyError();
 const {mode,prices}=config;
 const tier:PaidPlan=(input?.plan as PaidPlan)??"Pro";
 if(tier!=="Pro"&&tier!=="Premium")return invalid();
 const priceId=prices[tier];
 if(!priceId)return notSold(tier);
 // Resolve origin before consent so agent deployments with no public origin still fail closed (503).
 const origin=originOf();
 // Saul B2: express request for immediate performance (§ 356(5) Nr. 2 BGB) must be recorded before Checkout.
 if(!acceptedEuWithdrawalConsent(input?.euWithdrawalConsent))
  return json({error:"Confirm the EU withdrawal acknowledgement before checkout."},400);
 const account=await billingAccount(mode,id);
 if(account&&account.plan!=="Free")return json({error:"You already have a paid plan. Use Manage billing."},409);
 const price=await stripe.prices.retrieve(priceId);
 if(price.livemode!==(mode==="live")||!price.active||price.currency!=="usd"||price.unit_amount!==paidPrices[tier]*100||
  price.recurring?.interval!=="month"||price.recurring.interval_count!==1)
  throw new BillingSetupError(`The Stripe price for ${tier} doesn’t match the plan`);
 const customer=account?.customer??await rememberBillingCustomer(mode,id,(await stripe.customers.create({
  email,metadata:{startfund_account:id},
 },{idempotencyKey:`startfund-account-${mode}-${id}-${idemHash(email)}`})).id);
 const [latest]=(await stripe.checkout.sessions.list({customer,limit:1})).data;
 const subscriptions=await stripe.subscriptions.list({customer,status:"all",limit:100});
 if(subscriptions.data.some(s=>!canCheckout(s.status))||subscriptions.has_more)
  return json({error:"You already have a subscription. Use Manage billing."},409);
 if(latest?.status==="open"){
  if(latest.client_reference_id!==id)return json({error:"Finish the other checkout before starting a new one."},409);
  if(latest.metadata?.startfund_price===priceId&&latest.metadata?.eu_withdrawal_consent==="1")return checkoutUrl(latest);
  await stripe.checkout.sessions.expire(latest.id);
 }
 const consent=await recordEuWithdrawalConsent({
  stripeMode:mode,accountId:id,plan:tier,
  ip:request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim()??null,
  userAgent:request?.headers.get("user-agent")??null,
 });
 const session=await stripe.checkout.sessions.create({
  mode:"subscription",customer,client_reference_id:id,line_items:[{price:priceId,quantity:1}],
  ui_mode:"hosted_page",billing_address_collection:"auto",phone_number_collection:{enabled:false},
  automatic_tax:{enabled:false},allow_promotion_codes:true,payment_method_collection:"always",
  submit_type:"pay",integration_identifier:"hosted_web_0001",origin_context:"web",
 custom_text:{submit:{message:`Subscribe to StartFund ${tier} for $${paidPrices[tier]} USD per month. The subscription renews monthly until you cancel. You can withdraw within 14 days using the "Vertrag widerrufen" link in the website footer.`}},
  // EU withdrawal consent is collected on-site before this session. Stripe Dashboard
  // terms_of_service URL is not assumed configured, so consent_collection is omitted here.
  metadata:{
   startfund_price:priceId,
   eu_withdrawal_consent:"1",
   eu_withdrawal_consent_id:consent.id,
   eu_withdrawal_consented_at:consent.consentedAt,
  },
  success_url:`${origin}/pricing/success?session_id={CHECKOUT_SESSION_ID}`,cancel_url:`${origin}/pricing`,
 },{idempotencyKey:`startfund-checkout-${mode}-${customer}-${idemHash(latest?.id??"first",priceId,origin)}`});
 if(session.id)await attachConsentCheckoutSession(mode,consent.id,session.id);
 if((await billingAccount(mode,id))?.customer!==customer){
  await stripe.checkout.sessions.expire(session.id);
  return json({error:"Your billing account changed. Try again."},409);
 }
 const {analyticsDistinctId,trackSafe}=await import("./analytics");
 trackSafe("checkout_started",analyticsDistinctId(id),{plan:tier,mode});
 return checkoutUrl(session);
}

async function activePaidSubscription(stripe:Stripe,customer:string){
 const listed=await stripe.subscriptions.list({customer,status:"all",limit:100});
 return listed.data.find(s=>s.status==="active"||s.status==="trialing"||s.status==="past_due")??null;
}

function subscriptionPeriodEnd(sub:Stripe.Subscription){
 const top=(sub as Stripe.Subscription&{current_period_end?:number}).current_period_end;
 if(typeof top==="number")return top;
 const item=sub.items?.data?.[0] as {current_period_end?:number}|undefined;
 return typeof item?.current_period_end==="number"?item.current_period_end:null;
}

type CancelMatchResult=
 |{matched:false}
 |{matched:true;scheduled:false;alreadyCancelling:true;subscriptionId:string;endsAt:string|null}
 |{matched:true;scheduled:true;alreadyCancelling:false;subscriptionId:string;endsAt:string|null};

async function cancelMatchedSubscription(stripe:Stripe,config:Config,accountId:string):Promise<CancelMatchResult>{
 const account=await billingAccount(config.mode,accountId);
 if(!account||account.plan==="Free"||!account.customer)return {matched:false};
 const subscription=await activePaidSubscription(stripe,account.customer);
 if(!subscription)return {matched:false};
 if(subscription.cancel_at_period_end){
  const endsUnix=subscriptionPeriodEnd(subscription);
  return {
   matched:true,scheduled:false,alreadyCancelling:true,subscriptionId:subscription.id,
   endsAt:endsUnix?new Date(endsUnix*1000).toISOString():null,
  };
 }
 const updated=await stripe.subscriptions.update(subscription.id,{cancel_at_period_end:true});
 const endsUnix=subscriptionPeriodEnd(updated);
 return {
  matched:true,scheduled:true,alreadyCancelling:false,subscriptionId:subscription.id,
  endsAt:endsUnix?new Date(endsUnix*1000).toISOString():null,
 };
}

async function publicCancelRequest(
 request:Request,
 input:Record<string,unknown>|null,
 resolve:(accountId:string)=>Promise<{config:Config|null;stripe:Stripe|null}>,
){
 const name=typeof input?.name==="string"?input.name.trim():"";
 const email=typeof input?.email==="string"?input.email.trim().toLowerCase():"";
 const plan=typeof input?.plan==="string"?input.plan.trim():"";
 const cancelType=input?.cancelType==="extraordinary"?"extraordinary":"ordinary";
 const reason=typeof input?.reason==="string"?input.reason:"";
 const when=input?.when==="date"?"date":"earliest";
 const onDate=typeof input?.date==="string"?input.date:"";
 const details=typeof input?.invoice==="string"?input.invoice:"";
 if(!name||name.length>200||!email||!email.includes("@")||email.length>254)return invalid();
 try{await assertConsumerRequestRateLimit(clientIp(request),"cancel",email);}
 catch(err){
  if((err as {status?:number}).status===429)return json({error:"Too many requests. Try again later."},429);
  throw err;
 }
 const [row]=await (await db()).all("SELECT id,email FROM auth_user WHERE lower(email)=?",email);
 let matchedAccountId:string|null=null;
 let status:"received"|"review"="review";
 let keepSubscriptionUrl:string|null=null;
 let scheduledSubscriptionId:string|null=null;
 let cancellationEndsAt:string|null=null;
 let resolvedMode:"test"|"live"|null=null;
 // Ordinary + earliest + matching email (and plan if given) → cancel at period end. Name is collected, not matched.
 const canAutoCancel=cancelType==="ordinary"&&when==="earliest";
 if(row&&canAutoCancel){
  const accountId=String(row.id);
  const {config,stripe}=await resolve(accountId);
  if(config&&stripe){
   const account=await billingAccount(config.mode,accountId);
   if(account&&account.plan!=="Free"&&(!plan||plan===account.plan)){
    matchedAccountId=accountId;
    resolvedMode=config.mode;
    try{
     const result=await cancelMatchedSubscription(stripe,config,accountId);
     if(result.matched){
      status="received";
      cancellationEndsAt=result.endsAt;
      if(result.scheduled)scheduledSubscriptionId=result.subscriptionId;
     }
    }catch(err){logBillingError("billing_cancel_match_error",err);status="review";}
   }
  }
 }else if(row){
  const accountId=String(row.id);
  const {config}=await resolve(accountId);
  if(config){
   const account=await billingAccount(config.mode,accountId);
   if(account&&account.plan!=="Free"&&(!plan||plan===account.plan))matchedAccountId=accountId;
  }
 }
 const recorded=await recordConsumerRequest({
  kind:"cancel",name,email,details,plan:plan||null,cancelType,reason:cancelType==="extraordinary"?reason:null,
  when,onDate:when==="date"?onDate:null,matchedAccountId,status,
  ip:clientIp(request),userAgent:request.headers.get("user-agent"),
 });
 if(scheduledSubscriptionId&&matchedAccountId&&resolvedMode){
  try{
   const issued=await issueCancelUndoToken({
    requestId:recorded.id,accountId:matchedAccountId,stripeMode:resolvedMode,
    subscriptionId:scheduledSubscriptionId,email,
   });
   keepSubscriptionUrl=issued.url;
  }catch(err){logBillingError("billing_cancel_undo_token_error",err);}
 }
 let receiptFailed=false;
 try{
  await sendCancelReceiptEmail({
   email,name,receivedAt:recorded.receivedAt,requestId:recorded.id,keepSubscriptionUrl,
   endsAt:cancellationEndsAt,
  });
 }catch(err){
  logBillingError("billing_cancel_receipt_error",err);
  receiptFailed=true;
 }
 if(status==="review"||receiptFailed)await flagOwnerConsumerRequest({
  kind:"cancel",requestId:recorded.id,receivedAt:recorded.receivedAt,name,email,
  details:receiptFailed?`receipt_failed ${details||""}`.trim():details,
  plan:plan||null,cancelType,when,onDate:when==="date"?onDate:null,
  matchedAccountId,status:receiptFailed?"receipt_failed":status,
 }).catch(err=>logBillingError("billing_cancel_flag_error",err));
 // Public response must not disclose plan, end date, or whether the account matched.
 return json({ok:true,received:true});
}

async function publicWithdrawRequest(request:Request,input:Record<string,unknown>|null){
 const name=typeof input?.name==="string"?input.name.trim():"";
 const email=typeof input?.email==="string"?input.email.trim().toLowerCase():"";
 const details=typeof input?.details==="string"?input.details.trim():"";
 if(!name||name.length>200||!email||!email.includes("@")||email.length>254||!details||details.length>500)return invalid();
 try{await assertConsumerRequestRateLimit(clientIp(request),"withdraw",email);}
 catch(err){
  if((err as {status?:number}).status===429)return json({error:"Too many requests. Try again later."},429);
  throw err;
 }
 const recorded=await recordConsumerRequest({
  kind:"withdraw",name,email,details,status:"flagged",
  ip:clientIp(request),userAgent:request.headers.get("user-agent"),
 });
 try{await sendWithdrawReceiptEmail({email,name,details,receivedAt:recorded.receivedAt,requestId:recorded.id});}
 catch(err){
  logBillingError("billing_withdraw_receipt_error",err);
  await flagOwnerConsumerRequest({
   kind:"withdraw",requestId:recorded.id,receivedAt:recorded.receivedAt,name,email,
   details:`receipt_failed ${details}`,status:"receipt_failed",
  }).catch(flagErr=>logBillingError("billing_withdraw_flag_error",flagErr));
 }
 // Every withdrawal is reviewed for refund handling.
 await flagOwnerConsumerRequest({
  kind:"withdraw",requestId:recorded.id,receivedAt:recorded.receivedAt,name,email,details,status:"flagged",
 }).catch(err=>logBillingError("billing_withdraw_flag_error",err));
 return json({ok:true,received:true});
}

async function publicCancelUndo(request:Request,input:Record<string,unknown>|null,resolve:(accountId:string)=>Promise<{config:Config|null;stripe:Stripe|null}>){
 const token=typeof input?.token==="string"?input.token:"";
 const claimed=await consumeCancelUndoToken(token);
 if(!claimed)return json({error:"This keep-subscription link is invalid or expired."},401);
 const {config,stripe}=await resolve(claimed.accountId);
 if(!config||!stripe||config.mode!==claimed.stripeMode)return trouble("setup","cancel-undo");
 const account=await billingAccount(config.mode,claimed.accountId);
 if(!account?.customer)return json({error:"Could not restore this subscription."},409);
 try{
  const sub=await stripe.subscriptions.retrieve(claimed.subscriptionId);
  if(stripeId(sub.customer)!==account.customer)return invalid();
  if(sub.cancel_at_period_end)await stripe.subscriptions.update(claimed.subscriptionId,{cancel_at_period_end:false});
 }catch(err){
  logBillingError("billing_cancel_undo_error",err);
  return trouble(billingTrouble(err),"cancel-undo");
 }
 return json({ok:true});
}

const stripeFor=(config:Config)=>new Stripe(config.secretKey,{timeout:8000,maxNetworkRetries:1});

// Opens Stripe's portal: on the confirmation of one plan change when a plan is given, otherwise on its home page.
async function portalCore(stripe:Stripe,config:Config,account:{customer:string;plan:Plan},plan:unknown,origin:string){
 const {prices,portal}=config,{customer}=account;
 const return_url=`${origin}/pricing?billing=portal`;
 const general:Stripe.BillingPortal.SessionCreateParams={customer,return_url,...(portal?{configuration:portal}:{})};
 const open=async (input:Stripe.BillingPortal.SessionCreateParams)=>json({url:(await stripe.billingPortal.sessions.create(input)).url});
 if(plan===undefined)return open(general);
 if(plan!=="Pro"&&plan!=="Premium")return invalid();
 const price=prices[plan];
 if(!price)return notSold(plan);
 if(account.plan==="Free")return json({error:"You don’t have a paid plan to switch yet. Choose a plan to start one."},409);
 const already=()=>json({error:`You’re already on ${plan}.`},409);
 if(account.plan===plan)return already();
 const active=(await stripe.subscriptions.list({customer,limit:100})).data.filter(s=>s.status==="active"||s.status==="trialing");
 const at=(id?:string)=>active.flatMap(s=>s.items.data.filter(item=>item.price.id===id).map(item=>({subscription:s.id,item:item.id})))[0];
 // Stripe can be ahead of the webhook.
 if(at(price))return already();
 const found=at(prices[account.plan]);
 if(!found)return json({error:"We couldn’t find an active subscription to switch. Nothing was charged. Open Manage billing to check it."},409);
 try{
  return await open({...general,flow_data:{type:"subscription_update_confirm",
   subscription_update_confirm:{subscription:found.subscription,items:[{id:found.item,price,quantity:1}]},
   after_completion:{type:"redirect",redirect:{return_url}}}});
 }catch(err){
  // The portal isn't set up for switching, or this subscription can't be switched there. Its home page still works.
  if((err as {type?:string}).type!=="StripeInvalidRequestError")throw err;
  logBillingError("billing_switch_refused",err);
  return open(general);
 }
}

export function billingHandlers(liveConfig:Config|null=billingConfig(),liveStripe=liveConfig?stripeFor(liveConfig):null){
 // Swaps in Stripe's test config for a developer rehearsal account (#284); every other
 // account keeps the deployment's own config, resolved once and reused as-is.
 async function resolve(accountId?:string|null){
  const config=await billingConfigFor(liveConfig,accountId);
  return config===liveConfig?{config:liveConfig,stripe:liveStripe}:{config,stripe:config&&stripeFor(config)};
 }
 return {
  async status(request:Request){
   if(!liveConfig)return json({enabled:false,plan:"Free",pro:false,issued:false,customer:false});
   const user=await readAccount(request.headers);
   const {config,stripe}=await resolve(user?.id);
   const account=user&&config?await billingAccount(config.mode,user.id):null;
   const plan=account?.plan??"Free";
   return json({enabled:true,mode:config?.mode,signedIn:Boolean(user),plan,pro:plan!=="Free",issued:account?.issued??false,
    customer:Boolean(account),premiumEnabled:Boolean(config?.prices.Premium),
    paymentsReady:config&&stripe?await paymentsReady(config,stripe):true,
    legacyRestore:config?.mode==="test"&&(!account||!await hasBillingSubscription("test",account.customer))});
  },
  async browser(request:Request,action:BrowserAction){
   if(request.headers.get("authorization")||!validAccountOrigin(request)||
    !request.headers.get("content-type")?.startsWith("application/json"))return invalid();
   try{
    const input=await request.json().catch(()=>null) as Record<string,unknown>|null;
    // § 312k cancel and § 356a withdraw are public: no login, email link, or Stripe setup required to record.
    if(action==="cancel")return await publicCancelRequest(request,input,async accountId=>{
     const {config,stripe}=await resolve(accountId);
     return {config:config??null,stripe:stripe??null};
    });
    if(action==="withdraw")return await publicWithdrawRequest(request,input);
    if(action==="cancel-undo"){
     if(!liveConfig||!liveStripe)return trouble("setup",action);
     return await publicCancelUndo(request,input,async accountId=>{
      const {config,stripe}=await resolve(accountId);
      return {config:config??null,stripe:stripe??null};
     });
    }
    if(!liveConfig||!liveStripe)return trouble("setup",action);
    // MCP/agent checkout: buyer opens a hosted page and ticks consent personally.
    if(action==="checkout-consent"){
     const token=typeof input?.token==="string"?input.token:"";
     const claimed=verifyCheckoutConsentToken(token);
     if(!claimed)return json({error:"This checkout link is invalid or expired."},401);
     if(!acceptedEuWithdrawalConsent(input?.euWithdrawalConsent))
      return json({error:"Confirm the EU withdrawal acknowledgement before checkout."},400);
     const email=await accountEmail(claimed.accountId);
     if(!email)return json({error:"Account not found for this checkout link."},404);
     const {config,stripe}=await resolve(claimed.accountId);
     if(!config||!stripe)return trouble("setup","checkout");
     // Token already issued under the agent's metered create_checkout call.
     return checkoutCore(stripe,config,{plan:claimed.plan,euWithdrawalConsent:true},claimed.accountId,email,()=>siteOrigin(request),request);
    }
    const user=await readAccount(request.headers);
    if(!user)return json({error:"Sign in to manage billing."},401);
    const {id}=user;
    const {config,stripe}=await resolve(id);
    if(!config||!stripe)return trouble("setup",action);
    const {mode,prices}=config;
    if(action==="checkout"){
     // Reject missing EU consent before metering so failed acknowledgements do not burn the burst limit.
     if(!acceptedEuWithdrawalConsent(input?.euWithdrawalConsent))
      return json({error:"Confirm the EU withdrawal acknowledgement before checkout."},400);
     return await withUsage(request,"checkout","billing_checkout",async identity=>{
      if(identity.accountId!==id)return invalid();
      return checkoutCore(stripe,config,input,id,user.email,()=>siteOrigin(request),request);
     });
    }
    if(action==="restore"){
     if(mode!=="test")return json({error:"This subscription can’t be restored."},401);
     return await withUsage(request,"checkout","billing_restore",async identity=>{
      if(identity.accountId!==id)return invalid();
      const proof=typeof input?.key==="string"?{key:input.key.trim()}:{visitor:await legacyOwnerVisitor(request)};
      const customer=await restorableTestCustomer(id,proof);
      const rejected=()=>json({error:"This key can’t restore a billing account."},401);
      if(!customer)return rejected();
      const existing=(await billingAccount(mode,id))?.customer;
      if(existing&&existing!==customer){
       if(await hasBillingSubscription(mode,existing))return rejected();
       const open=await stripe.checkout.sessions.list({customer:existing,status:"open",limit:100});
       if(open.has_more||open.data.some(session=>session.client_reference_id!==id))return rejected();
       const subscribed=async ()=>{
        const subscriptions=await stripe.subscriptions.list({customer:existing,status:"all",limit:1});
        return subscriptions.data.length>0||subscriptions.has_more;
       };
       if(await subscribed())return rejected();
       for(const session of open.data)await stripe.checkout.sessions.expire(session.id);
       if(open.data.length&&await subscribed())return rejected();
      }
      return await restoreTestSubscription(id,customer)?json({ok:true}):rejected();
     });
    }
    const account=await billingAccount(mode,id);
    if(!account)return json({error:"No billing account found."},404);
    if(action==="confirm")return await withUsage(request,"billing","billing_confirm",async identity=>{
     if(identity.accountId!==id)return invalid();
     if(typeof input?.sessionId!=="string"||!/^cs_(test|live)_[a-zA-Z0-9]+$/.test(input.sessionId)||
      !input.sessionId.startsWith(`cs_${mode}_`))return invalid();
     const session=await stripe.checkout.sessions.retrieve(input.sessionId);
     const customer=stripeId(session.customer);
     if(session.livemode!==(mode==="live")||session.client_reference_id!==id||
      !customer||(await billingOwner(mode,customer))?.accountId!==id||session.mode!=="subscription"||session.status!=="complete"||
      !session.subscription||(session.payment_status!=="paid"&&session.payment_status!=="no_payment_required"))return invalid();
     return json({ok:true});
    });
    if(action==="claim")return await withUsage(request,"billing","billing_claim",async identity=>{
     if(identity.accountId!==id)return invalid();
     if(account.plan==="Free")return json({error:"A paid plan is not active yet."},409);
     const rotate=input?.rotate===true;
     const key=await claimProKey(mode,id,rotate);
     return key?json({key}):json({error:rotate?"Couldn’t replace your Pro API key. Check your billing status and try again.":"A Pro API key has already been issued."},409);
    });
    return await withUsage(request,"billing","billing_portal",async identity=>{
     if(identity.accountId!==id)return invalid();
     return await portalCore(stripe,config,account,input?.plan,siteOrigin(request));
    });
   }catch(err){
    logBillingError("billing_browser_error",err);
    return trouble(billingTrouble(err),action);
   }
  },
  async agent(request:Request){
   if(!liveConfig||!liveStripe)return trouble("setup","checkout");
   try{
    return await withUsage(request,"checkout","billing_checkout",async identity=>{
     if(identity.actor.startsWith("visitor:"))return json({error:"Sign in to start checkout."},401);
     if(!identity.accountId)return json({error:"This endpoint requires a signed-in account."},403);
     if(Number(request.headers.get("content-length")??"0")>65536)return json({error:"Checkout request too large."},413);
     const input=await request.json().catch(()=>null) as {plan?:unknown}|null;
     const tier:PaidPlan=(input?.plan as PaidPlan)??"Pro";
     if(tier!=="Pro"&&tier!=="Premium")return invalid();
     const {config,stripe}=await resolve(identity.accountId);
     if(!config||!stripe)return trouble("setup","checkout");
     if(!config.prices[tier])return notSold(tier);
     if(!(await paymentsReady(config,stripe)))throw new PaymentsNotReadyError();
     const account=await billingAccount(config.mode,identity.accountId);
     if(account&&account.plan!=="Free")return json({error:"You already have a paid plan. Use Manage billing."},409);
     // Agent consent is not enough: return a hosted page where the buyer ticks the box personally.
     const issued=issueCheckoutConsentToken({accountId:identity.accountId,plan:tier});
     if(!issued)throw new BillingSetupError("Checkout consent signing is not configured");
     const origin=agentSiteOrigin();
     return json({url:`${origin}/checkout/confirm?token=${encodeURIComponent(issued.token)}`});
    });
   }catch(err){
    logBillingError("billing_agent_error",err);
    const kind=billingTrouble(err);
    if(kind==="verifying")
     return json({error:"Agent payments are disabled while the operator completes payment verification. Do not retry this call."},503);
    return trouble(kind,"checkout");
   }
  },
  async webhook(request:Request){
   if(!liveConfig)return trouble("setup","webhook");
   const signature=request.headers.get("stripe-signature");
   if(!signature){
    await reportInvalidSignature("Stripe webhook missing signature");
    return json({error:"Invalid Stripe signature."},400);
   }
   // A deployment running live keys still accepts a developer's test-mode events,
   // each only under its own secret and its own livemode (#284).
   const testConfig=liveConfig.mode==="live"?billingTestConfig():null;
   const raw=await request.text();
   let event:Stripe.Event|undefined,config:Config|undefined;
   for(const candidate of testConfig?[liveConfig,testConfig]:[liveConfig]){
    try{event=Stripe.webhooks.constructEvent(raw,signature,candidate.webhookSecret);config=candidate;break;}catch{/* try the next secret */}
   }
   if(!event||!config){
    await reportInvalidSignature("Stripe webhook signature rejected");
    return json({error:"Invalid Stripe signature."},400);
   }
   const stripe=config===liveConfig?liveStripe!:stripeFor(config);
   const {mode,prices}=config;
   if(event.livemode!==(mode==="live"))return json({error:"Unexpected Stripe mode."},400);
   try{
    let customer:string|undefined,subscription:string|undefined,reference:string|null=null;
    switch(event.type){
     case "checkout.session.completed":{
      const session=event.data.object;
      if(session.mode!=="subscription")return json({ok:true});
      customer=stripeId(session.customer);subscription=stripeId(session.subscription);reference=session.client_reference_id;
      if(!reference)return json({ok:true});
      break;
     }
     case "customer.subscription.updated":
     case "customer.subscription.deleted":
      customer=stripeId(event.data.object.customer);subscription=event.data.object.id;
      break;
     case "invoice.payment_failed":
      customer=stripeId(event.data.object.customer);
      subscription=stripeId(event.data.object.parent?.subscription_details?.subscription);
      break;
     case "charge.dispute.created":
     case "charge.dispute.closed":{
      // Disputes reference a charge, not a customer. Resolve the customer, flag
      // the account, and email the team. Never auto-refund from this path.
      const dispute=event.data.object;
      const chargeId=stripeId(dispute.charge);
      if(!chargeId)return json({ok:true});
      if(await billingDisputeAlreadyApplied(mode,dispute.id,event.created,event.id))return json({ok:true});
      const charge=await stripe.charges.retrieve(chargeId);
      if(charge.livemode!==(mode==="live"))return json({error:"Unexpected Stripe mode."},400);
      const disputeCustomer=stripeId(charge.customer);
      if(!disputeCustomer)return json({ok:true});
      const open=event.type==="charge.dispute.created";
      const applied=await recordBillingDispute(mode,dispute.id,disputeCustomer,event.created,open,event.id);
      if(!applied)return json({ok:true});
      const owner=await billingOwner(mode,disputeCustomer);
      console.info(`Stripe dispute ${open?"opened":"closed"}`,{
       mode,eventId:event.id,disputeId:dispute.id,customer:disputeCustomer,accountId:owner?.accountId??null,open,applied,
      });
      await alertBillingTeam({
       subject:`dispute ${open?"opened":"closed"} ${dispute.id}`,
       lines:[
        `Event: ${event.type}`,
        `Dispute: ${dispute.id}`,
        `Status: ${dispute.status}`,
        `Reason: ${dispute.reason}`,
        `Amount: ${dispute.amount} ${dispute.currency}`,
        `Customer: ${disputeCustomer}`,
        `Account: ${owner?.accountId??"-"}`,
        `Flagged: ${open?"yes":"cleared"}`,
        "No automatic refund was issued.",
        "Review: Stripe Dashboard → Disputes",
       ],
      });
      if(open&&owner?.accountId){
       const {analyticsDistinctId,trackSafe}=await import("./analytics");
       trackSafe("dispute_opened",analyticsDistinctId(owner.accountId),{mode,event:event.type});
      }
      return json({ok:true});
     }
     default:return json({ok:true});
    }
    if(!customer||!subscription||await billingEventSeen(mode,event.id))return json({ok:true});
    const owner=await billingOwner(mode,customer);
    if(!owner||(reference&&owner.accountId!==reference&&owner.legacyVisitor!==reference))return json({ok:true});
    const current=await stripe.subscriptions.retrieve(subscription);
    if(current.livemode!==(mode==="live")||stripeId(current.customer)!==customer)return json({ok:true});
    const items=current.items.data;
    const tier=prices.Premium&&items.some(item=>item.price.id===prices.Premium)?"Premium":
     items.some(item=>item.price.id===prices.Pro)?"Pro":null;
    await recordBillingEvent(mode,event.id,event.created,customer,subscription,tier?current.status:"unentitled",tier??"Pro");
    if(owner.accountId){
     const {analyticsDistinctId,trackSafe}=await import("./analytics");
     const id=analyticsDistinctId(owner.accountId);
     if(event.type==="checkout.session.completed"||(event.type==="customer.subscription.updated"&&tier&&current.status==="active"))
      trackSafe("subscription_created",id,{plan:tier??"Pro",mode,status:current.status});
     if(event.type==="customer.subscription.deleted")
      trackSafe("subscription_canceled",id,{mode,status:current.status});
     if(event.type==="invoice.payment_failed")
      trackSafe("payment_failed",id,{mode,status:current.status});
    }
    // Cancellation confirmation emails are sent from cancelSubscriptionCore (Saul B8).
    // Contract confirmation email is durable-medium notice for § 356(5) Nr. 2 BGB (Saul B2).
    if(event.type==="checkout.session.completed"&&tier&&owner.accountId){
     const email=await accountEmail(owner.accountId);
     const consent=await latestConsentForAccount(mode,owner.accountId);
     if(email&&consent)await sendSubscriptionContractEmail({
      email,plan:tier,consentedAt:consent.consentedAt,consentText:consent.consentText,eventId:event.id,
     });
     if(current.status==="active"||current.status==="trialing") await alertPaidSubscription({plan:tier,accountId:owner.accountId,email,mode}).catch(()=>{});
    }
    return json({ok:true});
   }catch(error){
    const {captureException}=await import("./monitoring");
    captureException(error,{tags:{area:"billing_webhook",event_type:event.type},extra:{eventId:event.id}});
    return json({error:"Could not process Stripe event. Retry later."},500);
   }
  },
 };
}
