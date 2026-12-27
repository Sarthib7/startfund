import { adminOriginOk, isAdmin } from "../../../../lib/admin";
import {fundingRankingSetting,setFundingRankingMode} from "../../../../lib/funding-ranking";

const headers={"Cache-Control":"no-store"};
export async function GET(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 return Response.json({mode:await fundingRankingSetting()},{headers});
}

export async function POST(request:Request){
 if(!await isAdmin(request.headers))return new Response(null,{status:404});
 if(request.headers.get("sec-fetch-site")==="cross-site"||!adminOriginOk(request)||!request.headers.get("content-type")?.startsWith("application/json"))
  return Response.json({error:"Invalid request."},{status:403,headers});
 const mode=(await request.json().catch(()=>null))?.mode;
 if(mode!=="hybrid"&&mode!=="baseline")return Response.json({error:"Invalid ranking mode."},{status:400,headers});
 await setFundingRankingMode(mode);
 return Response.json({mode},{headers});
}
