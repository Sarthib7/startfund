import {captureException,captureMessage} from "../../../lib/monitoring";

// Browser errors post here so CSP connect-src 'self' does not need a third-party
// host. Always returns 204; never reflects request bodies back to the client.
export const runtime="nodejs";
export const dynamic="force-dynamic";

export async function POST(request:Request){
 const raw=await request.json().catch(()=>null);
 if(!raw||typeof raw!=="object")return new Response(null,{status:204});
 const body=raw as {message?:unknown;digest?:unknown;stack?:unknown};
 const message=typeof body.message==="string"?body.message.slice(0,500):"Client error";
 const digest=typeof body.digest==="string"?body.digest.slice(0,120):undefined;
 const stack=typeof body.stack==="string"?body.stack.slice(0,2000):undefined;
 if(stack)captureException(Object.assign(new Error(message),{stack}),{tags:{source:"client"},extra:{digest}});
 else captureMessage(message,{tags:{source:"client"},extra:{digest}});
 return new Response(null,{status:204});
}
