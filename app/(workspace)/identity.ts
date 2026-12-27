import { cache } from "react";
import { headers } from "next/headers";
import { readAccount } from "../../lib/accounts";
import { chosenProduct,listProducts } from "../../lib/products";
import { usageIdentity } from "../../lib/usage";

// The layout and the page both need the plan. cache() keeps that to one lookup per request.
export const currentIdentity=cache(async ()=>usageIdentity(new Request("http://localhost/app",{headers:await headers()})));
export const currentUser=cache(async ()=>readAccount(await headers()));
export const currentProducts=cache(async ()=>{
 const id=(await currentIdentity())?.accountId,products=id?await listProducts(id):[];
 return {products,current:chosenProduct(products,await headers())};
});
