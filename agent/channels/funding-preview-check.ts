import {createHash} from "node:crypto";
import {defineChannel,POST} from "eve/channels";
import {readAccount} from "../../lib/accounts";

export default defineChannel({routes:[POST("/eve/v1/funding-preview-check",async(request,args)=>{
 if(process.env.VERCEL_ENV!=="preview"||Date.now()>1796135978146||request.headers.get("sec-fetch-site")==="cross-site")
  return new Response(null,{status:404});
 const account=await readAccount(request.headers);
 if(!account||createHash("sha256").update(account.email).digest("hex")!=="238f6851fa5bf2766948b9cb84711a8611f49203e7f3974e678ab98b15cdd355")
  return new Response(null,{status:404});
 const result=await args.invokeTool("funding_catalog",{q:"Catalyse NEB 2027",source:"Community-submitted · reviewed"},
  {auth:{principalId:account.id,principalType:"user",authenticator:"startfund-account",attributes:{}}});
 if(result.outcome!=="completed")return Response.json({outcome:result.outcome},{status:502});
 const output=result.output as {opportunities:{title:string}[]};
 return Response.json({matched:output.opportunities.some(o=>o.title==="Catalyse NEB 2027 Open Call")});
})]});
