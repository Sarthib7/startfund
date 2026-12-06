import {v1Access,v1Json} from "../../../../../lib/funding-api-v1";
import {fundingDetails} from "../../../../../lib/store";
import {withUsage} from "../../../../../lib/usage";

export async function GET(request:Request,{params}:{params:Promise<{id:string}>}){
 const {id}=await params;
 if(!id||id.length>300)return v1Json({error:"Invalid catalog ID."},400);
 return withUsage(request,"catalog","v1:details",async()=>{
  const record=await fundingDetails(id);
  return record?v1Json(record):v1Json({error:"Catalog entry not found."},404);
 },{...v1Access,scope:"funding:read"});
}
