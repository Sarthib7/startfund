import type {PaidPlan} from "../../lib/plans";

export function shouldRetryBillingStatus(flow:"checkout"|"portal"|null,status:{enabled:boolean;pro:boolean}|undefined,checks:number){
 if(checks>=15)return false;
 if(flow==="portal")return !status||status.enabled&&status.pro;
 return flow==="checkout"&&status?.enabled===true&&!status.pro;
}

// ?plan=Pro is the plan someone picked before signing in. It only counts for an account that can still buy it.
export function pickedPlan(search:string,status:{enabled:boolean;signedIn:boolean;pro:boolean;premiumEnabled:boolean;paymentsReady?:boolean}):PaidPlan|null{
 const plan=new URLSearchParams(search).get("plan");
 if(!status.enabled||!status.signedIn||status.pro||status.paymentsReady===false)return null;
 return plan==="Pro"||plan==="Premium"&&status.premiumEnabled?plan:null;
}
