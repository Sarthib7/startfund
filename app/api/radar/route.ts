import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { profileCookie,radarProfileId,signedProfileId } from "../../../lib/accounts";
import { profileSchema } from "../../../lib/domain";
import { newProduct,productHeader } from "../../../lib/product-keys";
import { addProduct,listProducts,productGone,productLimitReached,rememberProduct,saveProduct } from "../../../lib/products";
import { productLimits } from "../../../lib/plans";
import { withPotential } from "../../../lib/potential-scan";
import { completedRadar, save } from "../../../lib/store";
import { withUsage } from "../../../lib/usage";
import { visibleRadar } from "../../../lib/visibility";
export async function POST(request:Request){
 if(request.headers.get("sec-fetch-site")==="cross-site" || !request.headers.get("content-type")?.startsWith("application/json")) return NextResponse.json({error:"Invalid request"},{status:403});
 const raw=await request.json().catch(()=>null);
 const profile=profileSchema.safeParse(raw);
 if(!profile.success) return NextResponse.json({error:"Check your startup profile and select at least one need."},{status:400});
 const adding=request.headers.get(productHeader)===newProduct;
 return withUsage(request,"scan","scan",async identity=>{
  const {accountId,plan}=identity,id=await radarProfileId(request.headers,accountId)??randomUUID();
  const result={...await completedRadar(profile.data,identity.actor),scanId:randomUUID()};
  const response=NextResponse.json(visibleRadar(await withPotential(result,profile.data),plan,profile.data));
  if(accountId&&adding){
   const key=await addProduct(accountId,plan,profile.data,result);
   if(!key)return productLimitReached(plan);
   rememberProduct(response,request,key);
   return response;
  }
  if(accountId)return await saveProduct(accountId,id,profile.data,result)?response:productGone();
  await save(id,profile.data,result);
  const signed=signedProfileId(id);
  if(signed)response.cookies.set(profileCookie,signed,{httpOnly:true,sameSite:"lax",path:"/",secure:request.headers.get("x-forwarded-proto")==="https" || new URL(request.url).protocol==="https:",maxAge:60*60*24*90});
  return response;
 },adding?{
  // Before the search is counted, so a full plan doesn't cost one.
  async recover({accountId,plan}){
   if(!accountId)return NextResponse.json({error:"Sign in to add a product."},{status:401});
   if((await listProducts(accountId)).length>=productLimits[plan])return productLimitReached(plan);
  },
 }:{});
}
