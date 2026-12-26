import {billingHandlers} from "../../../../lib/billing";

export async function POST(request:Request){
 return billingHandlers().agent(request);
}

const notFound=()=>new Response(null,{status:404});
export const GET=notFound,PUT=notFound,PATCH=notFound,DELETE=notFound;
