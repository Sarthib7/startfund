const owner={startfund_billing:"portal"};

// Creates or updates the one portal configuration this script owns, found again through its metadata.
export async function ensurePortalConfiguration(stripe,prices){
 let found;
 for await(const candidate of stripe.billingPortal.configurations.list({limit:100})){
  if(candidate.metadata?.startfund_billing!==owner.startfund_billing)continue;
  if(found)throw new Error("Duplicate portal configuration");
  found=candidate;
 }
 const input={
  name:"Startfund plans",metadata:owner,
  features:{
   subscription_update:{
    enabled:true,default_allowed_updates:["price"],proration_behavior:"always_invoice",
    products:[{product:"startfund_pro",prices:[prices.Pro]},{product:"startfund_premium",prices:[prices.Premium]}],
   },
   subscription_cancel:{enabled:true,mode:"at_period_end"},
   invoice_history:{enabled:true},
   payment_method_update:{enabled:true},
  },
 };
 const configuration=found?await stripe.billingPortal.configurations.update(found.id,{...input,active:true}):
  await stripe.billingPortal.configurations.create(input,{idempotencyKey:"startfund-portal-configuration"});
 return configuration.id;
}
