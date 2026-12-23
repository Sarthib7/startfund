const pro={scan:50,draft:30,lookup:100,assistant:200,agent:200,agent_updates:500,share:50,submission:10,feedback:20,checkout:5,auth:5} as const;
export const plans={
 Free:{scan:5,draft:3,lookup:10,assistant:20,agent:20,agent_updates:10,share:10,submission:3,feedback:5,checkout:5,auth:5},
 Pro:pro,
 Premium:pro,
} as const;
export const paidPrices={Pro:9,Premium:19} as const;
export type PaidPlan=keyof typeof paidPrices;
export type Plan=keyof typeof plans;

function positiveInt(value:string|undefined,fallback:number){
 const n=Number(value);
 return Number.isSafeInteger(n)&&n>0?n:fallback;
}
export function analysisLimit(plan:Plan){
 return plan==="Free"?positiveInt(process.env.FREE_ANALYSIS_TRIAL,1):
  plan==="Pro"?positiveInt(process.env.PRO_MONTHLY_ANALYSES,10):positiveInt(process.env.PREMIUM_MONTHLY_ANALYSES,30);
}
export const freeVisibleOpportunities=()=>positiveInt(process.env.FREE_VISIBLE_OPPORTUNITIES,5);
