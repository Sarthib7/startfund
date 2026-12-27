// Pure WebMCP logic for the /pricing subscribe tool. No DOM access here:
// the caller passes the page's document.modelContext and the component state.

export type SubscribePlan="Pro"|"Premium";

export type SubscribeState={
 enabled:boolean;
 signedIn:boolean;
 pro:boolean;
 premiumEnabled:boolean;
 plan:"Free"|"Pro"|"Premium";
 paymentsReady?:boolean;
};

export type ModelContextLike={
 registerTool(tool:SubscribeTool,options?:{signal?:AbortSignal}):unknown|Promise<unknown>;
};

export const subscribeToolInputSchema={
 type:"object",
 properties:{plan:{type:"string",enum:["Pro","Premium"] as SubscribePlan[]}},
} as const;

export type SubscribeTool={
 name:"startfund_subscribe";
 description:string;
 inputSchema:typeof subscribeToolInputSchema;
 annotations:{readOnlyHint:false;consequentialHint:true;untrustedContentHint:false};
 execute(args:{plan?:SubscribePlan}):Promise<string>;
};

export type SubscribeToolContext={
 getState():SubscribeState|undefined;
 requestConfirm(plan:SubscribePlan):Promise<boolean>;
 startCheckout(plan:SubscribePlan):Promise<{url?:string;error?:string}>;
};

export function webmcpAvailable(doc:unknown):doc is {modelContext:ModelContextLike}{
 if(typeof doc!=="object"||doc===null)return false;
 if(!("modelContext" in doc))return false;
 const modelContext=doc.modelContext;
 if(typeof modelContext!=="object"||modelContext===null)return false;
 if(!("registerTool" in modelContext))return false;
 return typeof modelContext.registerTool==="function";
}

export function buildSubscribeTool(ctx:SubscribeToolContext):SubscribeTool{
 return {
  name:"startfund_subscribe",
  description:"Opens the Stripe-hosted subscription checkout for the signed-in Startfund account after the human confirms in the page. Returns what happened as text; never charges by itself.",
  inputSchema:subscribeToolInputSchema,
  annotations:{readOnlyHint:false,consequentialHint:true,untrustedContentHint:false},
  async execute(args){
   const state=ctx.getState();
   if(!state)return "Billing status hasn't loaded on the pricing page yet. Ask the user to try again in a moment.";
   if(!state.enabled)return "Billing is unavailable on this Startfund deployment right now. No subscription can be started.";
   if(!state.signedIn)return "The user isn't signed in to Startfund. They need to sign in on the pricing page before subscribing.";
   if(state.pro)return `The user is already subscribed to ${state.plan}. No new checkout is needed.`;
   if(state.paymentsReady===false)return "Paid plans aren't open yet on this deployment. Stripe is still verifying the business. The free plan keeps working, and no charge can happen.";
   const plan=args?.plan??"Pro";
   if(plan!=="Pro"&&plan!=="Premium")return "Unsupported plan. The only Startfund plans are \"Pro\" and \"Premium\".";
   if(plan==="Premium"&&!state.premiumEnabled)return "Premium upgrades are not available on this deployment yet. Only Pro can be purchased right now.";
   const confirmed=await ctx.requestConfirm(plan);
   if(!confirmed)return `The user cancelled the upgrade to ${plan}. Nothing was charged.`;
   const result=await ctx.startCheckout(plan);
   if(result.error)return result.error;
   if(result.url)return `Opened Stripe-hosted checkout for ${plan} at ${result.url}. The user completes payment on the Stripe page.`;
   return `Started checkout for ${plan}, but no payment link came back.`;
  },
 };
}

export async function registerSubscribeTool(modelContext:ModelContextLike,ctx:SubscribeToolContext,options:{signal?:AbortSignal}={}){
 await modelContext.registerTool(buildSubscribeTool(ctx),{signal:options.signal});
}
