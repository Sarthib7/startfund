import {z} from "zod";
import {agencyKeyOwner,keyResponse} from "../../../../../lib/agency-key-management";
import {revokeAgencyKey} from "../../../../../lib/agency-keys";

export async function DELETE(request:Request,{params}:{params:Promise<{id:string}>}){
 const owner=await agencyKeyOwner(request,true);
 if(owner instanceof Response)return owner;
 const {id}=await params;
 if(!z.uuid().safeParse(id).success||!await revokeAgencyKey(owner,id))return keyResponse({error:"API key not found."},404);
 return new Response(null,{status:204,headers:{"Cache-Control":"no-store"}});
}
