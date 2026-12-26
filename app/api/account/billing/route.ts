import {billingStatus} from "../../../../lib/account-state";

export async function GET(request:Request){
 return billingStatus(request);
}

const notFound=()=>new Response(null,{status:404});
export const POST=notFound,PUT=notFound,PATCH=notFound,DELETE=notFound;
