import { NextResponse } from "next/server";
import { readAccount,validAccountOrigin } from "../../../lib/accounts";
import { firstProduct } from "../../../lib/product-keys";
import { chosenProduct,listProducts,rememberProduct,removeProduct } from "../../../lib/products";

async function change(request:Request,remove:boolean){
 if(!validAccountOrigin(request,{requireOrigin:true})||!request.headers.get("content-type")?.startsWith("application/json"))return NextResponse.json({error:"Invalid request"},{status:403});
 const account=await readAccount(request.headers);
 if(!account)return NextResponse.json({error:"Sign in to continue."},{status:401});
 const input=await request.json().catch(()=>null),products=await listProducts(account.id);
 const product=products.find(({key})=>key===input?.product);
 if(!product)return NextResponse.json({error:"We couldn’t find this product. Reload the page to see your products."},{status:404});
 const response=NextResponse.json({product:product.key});
 if(!remove)rememberProduct(response,request,product.key);
 else{
  // Without a remembered product, the oldest one left is next.
  if(chosenProduct(products,request.headers)===product)rememberProduct(response,request,firstProduct);
  await removeProduct(product.id);
 }
 return response;
}
export const POST=(request:Request)=>change(request,false);
export const DELETE=(request:Request)=>change(request,true);
