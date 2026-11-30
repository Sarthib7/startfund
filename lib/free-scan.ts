import {db} from "./database";

export async function claimFreeScan(userId:string,now=Date.now()){
 return Boolean(await (await db()).run("INSERT OR IGNORE INTO account_scan_usage(user_id,first_scan_at) VALUES (?,?)",userId,now));
}
export async function releaseFreeScan(userId:string){
 await (await db()).run("DELETE FROM account_scan_usage WHERE user_id=?",userId);
}
export async function freeScanUsed(userId:string){
 return Boolean((await (await db()).all("SELECT 1 FROM account_scan_usage WHERE user_id=?",userId))[0]);
}
