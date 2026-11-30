import {unsubscribePremium} from "../../../../lib/premium-preferences";

const headers={"cache-control":"no-store","referrer-policy":"no-referrer",
 "content-type":"text/html; charset=utf-8",
 "content-security-policy":"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const token=(request:Request)=>new URL(request.url).searchParams.get("token")??"";

export function GET(request:Request){
 if(!token(request))return new Response(null,{status:400,headers});
 return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Unsubscribe from Startfund</title><main><h1>Stop Startfund funding emails</h1><form method="post"><button name="List-Unsubscribe" value="One-Click">Unsubscribe</button></form></main></html>`,{headers});
}

export async function POST(request:Request){
 const form=await request.formData().catch(()=>null);
 if(form?.get("List-Unsubscribe")!=="One-Click")return new Response(null,{status:400,headers});
 const ok=await unsubscribePremium(token(request));
 return new Response(ok?"You’re unsubscribed from Startfund funding emails.":"This unsubscribe link is invalid or no longer active.",
  {status:ok?200:404,headers:{...headers,"content-type":"text/plain; charset=utf-8"}});
}
