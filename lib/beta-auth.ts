import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

export const betaCookie="startfund-beta";
export const betaSessionMs=7*24*60*60*1000;
export const betaInviteMs=30*24*60*60*1000;
const alphabet="0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const invitePattern=/^[0-9A-HJKMNP-TV-Z]{16}$/;

function secret(){
 return process.env.RADAR_AUTH_SECRET||process.env.RADAR_USAGE_SECRET||null;
}
export function betaAuthConfigured(){
 return Boolean(secret());
}
const digest=(value:string)=>createHash("sha256").update(value).digest();
const hash=(value:string)=>digest(value).toString("hex");
const mac=(value:string,key:string)=>createHmac("sha256",key).update(value).digest("base64url");
const sameMac=(a:string,b:string)=>timingSafeEqual(digest(a),digest(b));

function randomCode(){
 const bytes=randomBytes(16);
 let raw="";
 for(let i=0;i<16;i++)raw+=alphabet[bytes[i]&31];
 return raw.replace(/(.{4})(?=.)/g,"$1-");
}
export function canonicalInviteCode(value:string){
 const code=value.trim().toUpperCase().replace(/[\s-]/g,"");
 return invitePattern.test(code)?code:null;
}
export function inviteCodeHash(value:string){
 const code=canonicalInviteCode(value);
 return code?hash(code):null;
}
async function database(){
 return (await import("./database")).db();
}

export async function createBetaInvite(now=Date.now(),options:{email?:string;note?:string}={}){
 const code=randomCode(), canonical=canonicalInviteCode(code);
 if(!canonical)throw new Error("Generated invite code was invalid.");
 const expires=now+betaInviteMs;
 const email=options.email?.trim().toLowerCase()||null;
 const note=options.note?.trim().slice(0,140)||null;
 await (await database()).run(
  "INSERT INTO beta_invites (id,code_hash,created,expires,email,note) VALUES (?,?,?,?,?,?)",
  randomUUID(),hash(canonical),now,expires,email,note,
 );
 return {code,expires};
}

export type InviteState="unused"|"used"|"expired"|"cancelled";
export type InviteRow={id:string;note:string|null;email:string|null;createdAt:string;expiresAt:string;state:InviteState};
function inviteState(row:Record<string,unknown>,now:number):InviteState{
 if(row.cancelled!=null)return "cancelled";
 if(row.used!=null)return "used";
 if(Number(row.expires)<=now)return "expired";
 return "unused";
}

// For the operator console: every invite, newest first, with its note and
// state. Codes are stored hashed, so a code is never shown again here.
export async function listBetaInvites(now=Date.now(),limit=200,offset=0){
 const store=await database();
 const rows=await store.all(
  "SELECT id,note,email,created,expires,used,cancelled FROM beta_invites ORDER BY created DESC LIMIT ? OFFSET ?",
  limit,offset,
 );
 const [{total}]=await store.all("SELECT COUNT(*) AS total FROM beta_invites");
 return {
  total:Number(total),
  invites:rows.map(row=>({
   id:String(row.id),note:row.note==null?null:String(row.note),email:row.email==null?null:String(row.email),
   createdAt:new Date(Number(row.created)).toISOString(),expiresAt:new Date(Number(row.expires)).toISOString(),
   state:inviteState(row,now),
  }))as InviteRow[],
 };
}

// Cancelling also ends the code now, so sign-up and the database's own registration guard refuse it too.
// Unused only: a used or already-cancelled invite cannot be cancelled again.
export async function cancelBetaInvite(id:string,now=Date.now()){
 return Boolean(await (await database()).run(
  "UPDATE beta_invites SET cancelled=?,expires=? WHERE id=? AND used IS NULL AND cancelled IS NULL AND expires>?",now,now,id,now,
 ));
}

// The code an email can use right now: creates a fresh one and cancels every
// other still-usable code already issued to that email, so resending always
// invalidates what came before it.
export async function reissueBetaInvite(email:string,now=Date.now()){
 const store=await database();
 const normalized=email.trim().toLowerCase();
 await store.run(
  "UPDATE beta_invites SET cancelled=?,expires=? WHERE email=? AND used IS NULL AND cancelled IS NULL AND expires>?",
  now,now,normalized,now,
 );
 return createBetaInvite(now,{email:normalized});
}

function sessionValue(expires:number,nonce:string,key:string){
 const payload=`v1.${expires}.${nonce}`;
 return `${payload}.${mac(payload,key)}`;
}
export function createBetaSession(now=Date.now()){
 const key=secret();
 if(!key)return null;
 const expires=now+betaSessionMs;
 return {expires,value:sessionValue(expires,randomBytes(24).toString("base64url"),key)};
}
export function verifyBetaSession(value:string|undefined,now=Date.now()){
 const key=secret();
 const parts=value?.split(".")??[];
 if(!key||parts.length!==4||parts[0]!=="v1")return null;
 const [,expiresText,nonce,signature]=parts;
 const expires=Number(expiresText);
 if(!Number.isSafeInteger(expires)||expires<=now||expires>now+betaSessionMs+1000)return null;
 if(!/^[A-Za-z0-9_-]{32}$/.test(nonce)||!/^[A-Za-z0-9_-]{43}$/.test(signature))return null;
 const payload=`v1.${expiresText}.${nonce}`;
 return sameMac(signature,mac(payload,key))?{expires}:null;
}

export async function redeemBetaInvite(input:string,now=Date.now()){
 const code=canonicalInviteCode(input);
 const session=createBetaSession(now);
 if(!code||!session)return null;
 const updated=await (await database()).run(
  "UPDATE beta_invites SET used=? WHERE code_hash=? AND used IS NULL AND cancelled IS NULL AND expires>?",
  now,hash(code),now,
 );
 return updated?session:null;
}

function secureCookie(request:Request){
 return request.headers.get("x-forwarded-proto")==="https"||new URL(request.url).protocol==="https:";
}
export function betaSessionCookie(request:Request,value:string,expires:number,now=Date.now()){
 const secure=secureCookie(request)?"; Secure":"";
 return `${betaCookie}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.max(1,Math.floor((expires-now)/1000))}${secure}`;
}
export function clearBetaSessionCookie(request:Request){
 const secure=secureCookie(request)?"; Secure":"";
 return `${betaCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}
export function readBetaSession(headers:Headers,now=Date.now()){
 const value=headers.get("cookie")?.match(/(?:^|;\s*)startfund-beta=([^;]+)/)?.[1];
 return verifyBetaSession(value,now);
}
