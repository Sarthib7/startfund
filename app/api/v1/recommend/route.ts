import {isJson,recommendInput,v1Access,v1Json} from "../../../../lib/funding-api-v1";
import {completedRadar} from "../../../../lib/store";
import {withUsage} from "../../../../lib/usage";

export async function POST(request:Request){
 if(!isJson(request))return v1Json({error:"Expected application/json."},415);
 const input=recommendInput.safeParse(await request.json().catch(()=>null));
 if(!input.success)return v1Json({error:"Check the project profile."},400);
 return withUsage(request,"scan","v1:recommend",async identity=>v1Json(await completedRadar(input.data.profile,identity.actor)),
  {...v1Access,scope:"funding:recommend"});
}
