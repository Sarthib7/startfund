import {updateQuery,v1Access,v1Json} from "../../../../lib/funding-api-v1";
import {agentUpdates} from "../../../../lib/store";
import {withUsage} from "../../../../lib/usage";

export async function GET(request:Request){
 const query=new URL(request.url).searchParams;
 const input=updateQuery.safeParse({cursor:query.get("cursor")??"0",limit:query.get("limit")??"50",type:query.get("type")??undefined});
 if(!input.success)return v1Json({error:"Invalid updates query."},400);
 const {cursor,limit,type}=input.data;
 return withUsage(request,"agent_updates","v1:updates",async()=>v1Json(await agentUpdates(cursor,limit,type)),
  {...v1Access,scope:"funding:updates"});
}
