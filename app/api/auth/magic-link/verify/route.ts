import { accountAuth } from "../../../../../lib/accounts";

export const runtime="nodejs";

export async function GET(request:Request){
 const instance=await accountAuth();
 if(!instance)return new Response("Email sign-in is unavailable.",{status:503});
 return instance.handler(request);
}
