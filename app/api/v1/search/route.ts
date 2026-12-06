import {parseCatalogQuery} from "../../../../lib/catalog-input";
import {v1Access,v1Json} from "../../../../lib/funding-api-v1";
import {catalog} from "../../../../lib/store";
import {withUsage} from "../../../../lib/usage";

export async function GET(request:Request){
 const query=new URL(request.url).searchParams;
 const input=parseCatalogQuery(name=>query.get(name));
 const funders=parseCatalogQuery(name=>name==="offset"?query.get("funderOffset"):undefined);
 if(!input.success||!funders.success)return v1Json({error:"Invalid search parameters."},400);
 return withUsage(request,"catalog","v1:search",async()=>{
  const {offset=0,limit=24}=input.data;
  const funderOffset=funders.data.offset??0;
  const result=await catalog(input.data,funderOffset);
  return v1Json({...result,nextOffset:offset+limit<result.totalOpportunities?offset+limit:null,
   nextFunderOffset:funderOffset+limit<result.totalFunders?funderOffset+limit:null});
 },{...v1Access,scope:"funding:read"});
}
