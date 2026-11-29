export const runtime="nodejs";

export async function POST(){
 return Response.json({error:"Sign in with your email and invite code at /login."},{status:410,headers:{"Cache-Control":"no-store"}});
}
