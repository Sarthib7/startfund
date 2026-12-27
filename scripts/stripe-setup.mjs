import {createHash} from "node:crypto";
import {mkdir,writeFile} from "node:fs/promises";
import Stripe from "stripe";
import {ensurePortalConfiguration} from "./stripe-portal.mjs";

const eventTypes=["checkout.session.completed","customer.subscription.updated","customer.subscription.deleted","invoice.payment_failed"];
const secretKey=process.env.STRIPE_SECRET_KEY?.trim();
const mode=secretKey?.match(/^(?:sk|rk)_(test|live)_./)?.[1];
const site=URL.parse(process.argv[2]??"");
const owner={startfund_billing:"pro"};

if(!mode||!site||site.protocol!=="https:"||site.username||site.password||site.pathname!=="/"||site.search||site.hash){
 console.error("Set STRIPE_SECRET_KEY and run: node scripts/stripe-setup.mjs https://your-startfund-host.example");
 process.exit(1);
}

const stripe=new Stripe(secretKey,{maxNetworkRetries:2});
const webhookUrl=new URL("/api/billing/webhook",site).href;
const originId=createHash("sha256").update(webhookUrl).digest("hex").slice(0,24);
const secretPath=`.radar/stripe-webhook-${mode}-${originId}.env`;
const stop=message=>{console.error(message);process.exitCode=1;};

async function ensurePrice(tier,amount){
 const productId=`startfund_${tier.toLowerCase()}`;
 const lookupKey=`${productId}_usd_monthly`;
 const metadata={startfund_billing:tier.toLowerCase()};
 let product;
 try{product=await stripe.products.retrieve(productId);}
 catch(error){
  if(error?.code!=="resource_missing")throw error;
  product=await stripe.products.create({id:productId,name:`Startfund ${tier}`,metadata},{idempotencyKey:productId});
 }
 if(!product.active||product.metadata.startfund_billing!==metadata.startfund_billing||product.livemode!==(mode==="live"))
  throw new Error("Invalid existing product");
 const prices=await stripe.prices.list({lookup_keys:[lookupKey]});
 const price=prices.data[0]??await stripe.prices.create({
  product:product.id,lookup_key:lookupKey,currency:"usd",unit_amount:amount,recurring:{interval:"month"},
 },{idempotencyKey:lookupKey});
 if(!price.active||price.product!==product.id||price.currency!=="usd"||price.unit_amount!==amount||price.livemode!==(mode==="live")||
    price.recurring?.interval!=="month"||price.recurring.interval_count!==1)throw new Error("Invalid existing price");
 return price.id;
}
try{
 const pro=await ensurePrice("Pro",900);
 const premium=await ensurePrice("Premium",1900);
 let endpoint;
 for await(const candidate of stripe.webhookEndpoints.list({limit:100})){
  if(candidate.url!==webhookUrl)continue;
  if(candidate.metadata.startfund_billing!==owner.startfund_billing||endpoint)throw new Error("Existing unowned or duplicate webhook");
  endpoint=candidate;
 }
 if(endpoint){
  if(endpoint.api_version!==Stripe.API_VERSION)throw new Error("Webhook API version mismatch");
  if(endpoint.status!=="enabled"||[...endpoint.enabled_events].sort().join()!==[...eventTypes].sort().join())
   await stripe.webhookEndpoints.update(endpoint.id,{enabled_events:eventTypes,disabled:false});
  console.log("Existing webhook reused. Use its signing secret from Stripe Dashboard or the original local setup file.");
 }else{
  await mkdir(".radar",{recursive:true,mode:0o700});
  const created=await stripe.webhookEndpoints.create({
   url:webhookUrl,enabled_events:eventTypes,api_version:Stripe.API_VERSION,metadata:owner,
  },{idempotencyKey:`startfund-pro-webhook-${originId}`});
  if(!created.secret)throw new Error("Webhook signing secret not returned");
  await writeFile(secretPath,`STRIPE_WEBHOOK_SECRET=${created.secret}\n`,{mode:0o600,flag:"wx"});
  console.log(`New webhook signing secret saved to ${secretPath} (private file; do not print or commit it).`);
 }
 console.log(`STRIPE_PRICE_ID=${pro}`);
 console.log(`STRIPE_PREMIUM_PRICE_ID=${premium}`);
 console.log(`STRIPE_PORTAL_CONFIGURATION_ID=${await ensurePortalConfiguration(stripe,{Pro:pro,Premium:premium})}`);
}catch{
 stop("Stripe setup did not complete. Check the key’s permissions and the existing Startfund product, price, webhook, and customer portal configuration in Stripe Dashboard; a created webhook’s signing secret is available there.");
}
