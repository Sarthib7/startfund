import {agencyKeyOwner,keyResponse} from "../../../../lib/agency-key-management";
import {agencyKeyInput,createAgencyKey,listAgencyKeys} from "../../../../lib/agency-keys";
import {isJson} from "../../../../lib/funding-api-v1";

export async function GET(request:Request){
 const owner=await agencyKeyOwner(request);
 if(owner instanceof Response)return owner;
 return keyResponse({keys:await listAgencyKeys(owner)});
}

export async function POST(request:Request){
 const owner=await agencyKeyOwner(request,true);
 if(owner instanceof Response)return owner;
 if(!isJson(request))
  return keyResponse({error:"Expected application/json."},415);
 const input=agencyKeyInput.safeParse(await request.json().catch(()=>null));
 if(!input.success)return keyResponse({error:"Supply an agency slug, key name, and unique supported scopes."},400);
 return keyResponse(await createAgencyKey(owner,input.data),201);
}
