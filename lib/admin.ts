import { readAccount, validAccountOrigin } from "./accounts";
import { sameSecret } from "./usage";

function adminEmails(){
 return new Set((process.env.ADMIN_EMAILS??"").split(",").map(value=>value.trim().toLowerCase()).filter(Boolean));
}

// True for a script with the operator bearer token, or a signed-in account
// whose verified email is in ADMIN_EMAILS. An unverified email never counts:
// anyone can claim an address until they prove they read it.
export async function isAdmin(headers:Headers){
 const token=process.env.RADAR_ADMIN_TOKEN;
 const supplied=headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
 if(token&&supplied&&sameSecret(token,supplied))return true;
 const allowed=adminEmails();
 if(!allowed.size)return false;
 const account=await readAccount(headers);
 return Boolean(account?.emailVerified&&allowed.has(account.email.toLowerCase()));
}

// Whether a signed-in account (no bearer token involved) shows the operator
// link: same ADMIN_EMAILS rule as isAdmin, read from the account already
// loaded for the page so it costs nothing extra.
export function isAdminAccount(account:{email:string;emailVerified:boolean}|null|undefined){
 return Boolean(account?.emailVerified&&adminEmails().has(account.email.toLowerCase()));
}

// A mutating admin request authenticated by a bearer token (a script) skips
// the browser origin check, same as the other session-POST routes in this
// app (lib/billing.ts, lib/agency-key-management.ts). A request with no
// bearer token must be a same-origin session request.
export function adminOriginOk(request:Request){
 return Boolean(request.headers.get("authorization"))||validAccountOrigin(request);
}
