import {randomBytes,randomUUID} from "node:crypto";
import {z} from "zod";
import {billingAccount,proKeyHash,type StripeMode} from "./billing-state";
import {db} from "./database";

export const agencyScopes=["funding:read","funding:recommend","funding:report","funding:updates"] as const;
export type AgencyScope=(typeof agencyScopes)[number];
export const agencyKeyInput=z.object({
 agency:z.string().trim().min(1).max(64).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
 name:z.string().trim().min(1).max(80),
 scopes:z.array(z.enum(agencyScopes)).min(1).max(agencyScopes.length).refine(scopes=>new Set(scopes).size===scopes.length),
}).strict();
export const isAgencyKey=(value:string)=>/^sf_agency_[A-Za-z0-9_-]{43}$/.test(value);

type Owner={mode:StripeMode;accountId:string};
export async function createAgencyKey({mode,accountId}:Owner,input:z.infer<typeof agencyKeyInput>){
 const id=randomUUID(),key="sf_agency_"+randomBytes(32).toString("base64url"),createdAt=new Date().toISOString();
 await (await db()).run(`INSERT INTO agency_api_keys(id,account_id,stripe_mode,agency,name,scopes,key_hash,created_at)
  VALUES (?,?,?,?,?,?,?,?)`,id,accountId,mode,input.agency,input.name,JSON.stringify(input.scopes),proKeyHash(key),createdAt);
 return {...input,id,key,createdAt,revokedAt:null,requests:0};
}

export async function listAgencyKeys({mode,accountId}:Owner){
 const rows=await (await db()).all(`SELECT id,agency,name,scopes,created_at,revoked_at,requests FROM agency_api_keys
  WHERE account_id=? AND stripe_mode=? ORDER BY agency,created_at DESC,id`,accountId,mode);
 return rows.map(row=>({id:String(row.id),agency:String(row.agency),name:String(row.name),scopes:JSON.parse(String(row.scopes)) as AgencyScope[],
  createdAt:String(row.created_at),revokedAt:row.revoked_at===null?null:String(row.revoked_at),requests:Number(row.requests)}));
}

export async function revokeAgencyKey({mode,accountId}:Owner,id:string){
 return await (await db()).run(`UPDATE agency_api_keys SET revoked_at=coalesce(revoked_at,?)
  WHERE id=? AND account_id=? AND stripe_mode=?`,new Date().toISOString(),id,accountId,mode)>0;
}

export async function agencyKeyIdentity(mode:StripeMode,key:string){
 const [row]=await (await db()).all(`SELECT id,account_id,agency,scopes FROM agency_api_keys
  WHERE stripe_mode=? AND key_hash=? AND revoked_at IS NULL`,mode,proKeyHash(key));
 if(!row)return null;
 const accountId=String(row.account_id),plan=(await billingAccount(mode,accountId))?.plan;
 if(!plan||plan==="Free")return null;
 return {actor:"account:"+accountId,plan,agencyKey:{id:String(row.id),agency:String(row.agency),scopes:JSON.parse(String(row.scopes)) as AgencyScope[]}};
}
