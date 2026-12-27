import {readAccount,validAccountOrigin} from "./accounts";
import {billingAccount,billingConfig,billingConfigFor} from "./billing-state";

export const keyResponse=(data:unknown,status=200)=>Response.json(data,{status,headers:{"Cache-Control":"no-store"}});

export async function agencyKeyOwner(request:Request,write=false){
 if(request.headers.has("authorization"))
  return keyResponse({error:"Sign in to manage agency API keys."},401);
 if(write&&!validAccountOrigin(request))
  return keyResponse({error:"Invalid request."},403);
 const account=await readAccount(request.headers);
 if(!account)return keyResponse({error:"Sign in to manage agency API keys."},401);
 const config=await billingConfigFor(billingConfig(),account.id);
 if(!config)return keyResponse({error:"An active paid plan is required."},403);
 const billing=await billingAccount(config.mode,account.id);
 if(!billing||billing.plan==="Free")return keyResponse({error:"An active paid plan is required."},403);
 return {accountId:account.id,mode:config.mode};
}
