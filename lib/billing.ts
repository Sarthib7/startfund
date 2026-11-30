import Stripe from "stripe";
import {readAccount,validAccountOrigin} from "./accounts";
import {
 billingAccount,billingConfig,billingEventSeen,billingOwner,
 claimProKey,hasBillingSubscription,recordBillingEvent,rememberBillingCustomer,restorableTestCustomer,restoreTestSubscription,
} from "./billing-state";
import {paidPrices,type PaidPlan} from "./plans";
import {legacyOwnerVisitor,withUsage} from "./usage";

const json=(value:unknown,status=200)=>Response.json(value,{status,headers:{"Cache-Control":"no-store"}});
const invalid=()=>json({error:"Invalid billing request."},403);
const unavailable=()=>json({error:"Billing is coming soon."},503);
const failed=()=>json({error:"Billing is temporarily unavailable. Try again."},502);
const stripeId=(object:string|{id:string}|null|undefined)=>typeof object==="string"?object:object?.id;
const canCheckout=(status:string)=>status==="canceled"||status==="incomplete_expired";
type Config=NonNullable<ReturnType<typeof billingConfig>>;
type BrowserAction="checkout"|"confirm"|"portal"|"restore"|"claim";

function siteOrigin(request:Request){
 const browserOrigin=request.headers.get("origin");
 const configured=browserOrigin || process.env.RADAR_PUBLIC_ORIGIN ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL?`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`:request.url);
 const url=new URL(configured);
 if(url.protocol!=="https:"&&!(url.protocol==="http:"&&["localhost","127.0.0.1","[::1]"].includes(url.hostname)))throw new Error("Invalid billing origin");
 return url.origin;
}

export function billingHandlers(config:Config|null=billingConfig(),stripe=config?new Stripe(config.secretKey,{timeout:8000,maxNetworkRetries:1}):null){
 return {
  async status(request:Request){
   if(!config)return json({enabled:false,plan:"Free",pro:false,issued:false,customer:false});
   const user=await readAccount(request.headers);
   const account=user?await billingAccount(config.mode,user.id):null;
   const plan=account?.plan??"Free";
   return json({enabled:true,signedIn:Boolean(user),plan,pro:plan!=="Free",issued:account?.issued??false,
    customer:Boolean(account),premiumEnabled:Boolean(config.prices.Premium),
    legacyRestore:config.mode==="test"&&(!account||!await hasBillingSubscription("test",account.customer))});
  },
  async browser(request:Request,action:BrowserAction){
   if(!config||!stripe)return unavailable();
   if(request.headers.get("authorization")||!validAccountOrigin(request)||
    !request.headers.get("content-type")?.startsWith("application/json"))return invalid();
   try{
    const user=await readAccount(request.headers);
    if(!user)return json({error:"Sign in to manage billing."},401);
    const {id}=user,{mode,prices}=config;
    const input=await request.json().catch(()=>null);
    if(action==="checkout")return await withUsage(request,"checkout","billing_checkout",async identity=>{
     if(identity.accountId!==id)return invalid();
     const tier:PaidPlan=input?.plan??"Pro";
     if(tier!=="Pro"&&tier!=="Premium")return invalid();
     const priceId=prices[tier];
     if(!priceId)return unavailable();
     const origin=siteOrigin(request);
     const account=await billingAccount(mode,id);
     if(account&&account.plan!=="Free")return json({error:"You already have a paid plan. Use Manage billing."},409);
     const price=await stripe.prices.retrieve(priceId);
     if(price.livemode!==(mode==="live")||!price.active||price.currency!=="usd"||price.unit_amount!==paidPrices[tier]*100||
      price.recurring?.interval!=="month"||price.recurring.interval_count!==1)return failed();
     const customer=account?.customer??await rememberBillingCustomer(mode,id,(await stripe.customers.create({
      email:user.email,metadata:{startfund_account:id},
     },{idempotencyKey:`startfund-account-${mode}-${id}`})).id);
     const [latest]=(await stripe.checkout.sessions.list({customer,limit:1})).data;
     const subscriptions=await stripe.subscriptions.list({customer,status:"all",limit:100});
     if(subscriptions.data.some(s=>!canCheckout(s.status))||subscriptions.has_more)
      return json({error:"You already have a subscription. Use Manage billing."},409);
     if(latest?.status==="open"){
      if(latest.client_reference_id!==id)return json({error:"Finish the other checkout before starting a new one."},409);
      if(latest.metadata?.startfund_price===priceId)return latest.url?json({url:latest.url}):failed();
      await stripe.checkout.sessions.expire(latest.id);
     }
     const session=await stripe.checkout.sessions.create({
      mode:"subscription",customer,client_reference_id:id,line_items:[{price:priceId,quantity:1}],
      metadata:{startfund_price:priceId},
      success_url:`${origin}/pricing/success?session_id={CHECKOUT_SESSION_ID}`,cancel_url:`${origin}/pricing`,
     },{idempotencyKey:`startfund-checkout-${mode}-${customer}-${latest?.id??"first"}`});
     if((await billingAccount(mode,id))?.customer!==customer){
      await stripe.checkout.sessions.expire(session.id);
      return json({error:"Your billing account changed. Try again."},409);
     }
     return session.url?json({url:session.url}):failed();
    });
    if(action==="restore"){
     if(mode!=="test")return json({error:"This subscription can’t be restored."},401);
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
    }
    const account=await billingAccount(mode,id);
    if(!account)return json({error:"No billing account found."},404);
    if(action==="confirm"){
     if(typeof input?.sessionId!=="string"||!/^cs_(test|live)_[a-zA-Z0-9]+$/.test(input.sessionId)||
      !input.sessionId.startsWith(`cs_${mode}_`))return invalid();
     const session=await stripe.checkout.sessions.retrieve(input.sessionId);
     const customer=stripeId(session.customer);
     const subscriptionId=stripeId(session.subscription);
     if(session.livemode!==(mode==="live")||session.client_reference_id!==id||
      !customer||(await billingOwner(mode,customer))?.accountId!==id||session.mode!=="subscription"||session.status!=="complete"||
      !subscriptionId||(session.payment_status!=="paid"&&session.payment_status!=="no_payment_required"))return invalid();
     const current=await stripe.subscriptions.retrieve(subscriptionId);
     if(current.livemode!==(mode==="live")||stripeId(current.customer)!==customer)return invalid();
     const items=current.items.data;
     const tier=prices.Premium&&items.some(item=>item.price.id===prices.Premium)?"Premium":
      items.some(item=>item.price.id===prices.Pro)?"Pro":null;
     await recordBillingEvent(mode,`confirm_${input.sessionId}`,Math.floor(Date.now()/1000),customer,subscriptionId,
      tier?current.status:"unentitled",tier??"Pro");
     return json({ok:true});
    }
    if(action==="claim"){
     if(account.plan==="Free")return json({error:"A paid plan is not active yet."},409);
     const rotate=input?.rotate===true;
     const key=await claimProKey(mode,id,rotate);
     return key?json({key}):json({error:rotate?"Couldn’t replace your Pro API key. Check your billing status and try again.":"A Pro API key has already been issued."},409);
    }
    const portal=await stripe.billingPortal.sessions.create({customer:account.customer,return_url:`${siteOrigin(request)}/pricing?billing=portal`});
    return json({url:portal.url});
   }catch{
    return failed();
   }
  },
  async webhook(request:Request){
   if(!config||!stripe)return unavailable();
   const signature=request.headers.get("stripe-signature");
   if(!signature)return json({error:"Invalid Stripe signature."},400);
   let event:Stripe.Event;
   try{
    const raw=await request.text();
    event=stripe.webhooks.constructEvent(raw,signature,config.webhookSecret);
   }catch{
    return json({error:"Invalid Stripe signature."},400);
   }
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
    return json({ok:true});
   }catch{
    return json({error:"Could not process Stripe event. Retry later."},500);
   }
  },
 };
}
