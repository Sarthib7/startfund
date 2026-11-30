import {createHash,randomUUID} from "node:crypto";
import {mkdir,readFile,rename,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import Stripe from "stripe";

const eventTypes=["checkout.session.completed","customer.subscription.updated","customer.subscription.deleted","invoice.payment_failed"];
const owner={startfund_billing:"pro"};

async function ensurePrice(stripe,mode,tier,amount){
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

async function ensurePortal(stripe,mode,site,originId){
 const configs=stripe.billingPortal.configurations;
 const metadata={startfund_billing:"portal",startfund_origin:originId};
 let portal;
 for await(const candidate of configs.list({limit:100})){
  if(candidate.metadata.startfund_billing!==metadata.startfund_billing||candidate.metadata.startfund_origin!==originId)continue;
  if(portal)throw new Error("Duplicate Startfund portal configuration");
  portal=candidate;
 }
 portal??=await configs.create({
  name:"Startfund billing",metadata,default_return_url:new URL("/pricing?billing=portal",site).href,
  features:{invoice_history:{enabled:true},payment_method_update:{enabled:true},subscription_cancel:{enabled:true}},
 },{idempotencyKey:`startfund-portal-${mode}-${originId}`});
 if(!portal.active||portal.livemode!==(mode==="live")||!portal.features.subscription_cancel.enabled)
  throw new Error("Invalid existing portal configuration");
 return portal.id;
}

export async function stripeSetup(stripe,mode,site,directory=".radar"){
 const webhookUrl=new URL("/api/billing/webhook",site).href;
 const originId=createHash("sha256").update(webhookUrl).digest("hex").slice(0,24);
 const outputPath=join(directory,`stripe-webhook-${mode}-${originId}.env`);
 const pro=await ensurePrice(stripe,mode,"Pro",900);
 const premium=await ensurePrice(stripe,mode,"Premium",1900);
 const portal=await ensurePortal(stripe,mode,site,originId);
 let endpoint;
 for await(const candidate of stripe.webhookEndpoints.list({limit:100})){
  if(candidate.url!==webhookUrl)continue;
  if(candidate.metadata.startfund_billing!==owner.startfund_billing||endpoint)throw new Error("Existing unowned or duplicate webhook");
  endpoint=candidate;
 }
 let signingSecret;
 if(endpoint){
  if(endpoint.api_version!==Stripe.API_VERSION)throw new Error("Webhook API version mismatch");
  if(endpoint.status!=="enabled"||[...endpoint.enabled_events].sort().join()!==[...eventTypes].sort().join())
   await stripe.webhookEndpoints.update(endpoint.id,{enabled_events:eventTypes,disabled:false});
  const saved=await readFile(outputPath,"utf8").catch(error=>{if(error.code!=="ENOENT")throw error;return "";});
  signingSecret=saved.match(/^STRIPE_WEBHOOK_SECRET=(whsec_[A-Za-z0-9]+)$/m)?.[1];
 }else{
  const created=await stripe.webhookEndpoints.create({
   url:webhookUrl,enabled_events:eventTypes,api_version:Stripe.API_VERSION,metadata:owner,
  },{idempotencyKey:`startfund-pro-webhook-${originId}`});
  if(!created.secret)throw new Error("Webhook signing secret not returned");
  signingSecret=created.secret;
 }
 const output=[`STRIPE_PRICE_ID=${pro}`,`STRIPE_PREMIUM_PRICE_ID=${premium}`,`STRIPE_PORTAL_CONFIGURATION_ID=${portal}`];
 if(signingSecret)output.push(`STRIPE_WEBHOOK_SECRET=${signingSecret}`);
 await mkdir(directory,{recursive:true,mode:0o700});
 const pending=`${outputPath}.${randomUUID()}.tmp`;
 try{
  await writeFile(pending,output.join("\n")+"\n",{mode:0o600,flag:"wx"});
  await rename(pending,outputPath);
 }finally{
  await rm(pending,{force:true});
 }
 return {outputPath,hasSigningSecret:Boolean(signingSecret)};
}

async function main(){
 const secretKey=process.env.STRIPE_SECRET_KEY?.trim();
 const mode=secretKey?.match(/^(?:sk|rk)_(test|live)_./)?.[1];
 const site=URL.parse(process.argv[2]??"");
 if(!mode||!site||site.protocol!=="https:"||site.username||site.password||site.pathname!=="/"||site.search||site.hash){
  console.error("Set STRIPE_SECRET_KEY and run: node scripts/stripe-setup.mjs https://your-startfund-host.example");
  process.exitCode=1;
  return;
 }
 try{
  const result=await stripeSetup(new Stripe(secretKey,{maxNetworkRetries:2}),mode,site);
  console.log(`Stripe ${mode} configuration saved to ${result.outputPath} (private file; do not print or commit it).`);
  if(!result.hasSigningSecret){
   console.error("This existing webhook's signing secret is not in the local setup file. Retrieve it securely from the matching endpoint in Stripe Dashboard before deployment.");
   process.exitCode=1;
  }
 }catch{
  console.error("Stripe setup did not complete. Check key permissions and the existing Startfund product, price, webhook, and portal configuration in Stripe Dashboard.");
  process.exitCode=1;
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
