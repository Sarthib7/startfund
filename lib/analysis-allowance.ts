import {db} from "./database";
import {analysisLimit,type Plan} from "./plans";

export type AnalysisBalance={plan:Plan;remaining:number;limit:number;inviteRemaining:number;resetAt?:string};

function period(plan:Plan,now:Date){
 return plan==="Free"?"trial":now.toISOString().slice(0,7);
}

export async function analysisBalance(accountId:string,plan:Plan,now=new Date()):Promise<AnalysisBalance>{
 const limit=analysisLimit(plan);
 const [row]=await (await db()).all(`SELECT
  (SELECT used FROM account_analysis_usage WHERE user_id=? AND period=?) AS used,
  (SELECT remaining FROM account_starter_credits WHERE user_id=?) AS invite`,accountId,period(plan,now),accountId);
 const inviteRemaining=plan==="Free"?Number(row.invite??0):0;
 return {plan,remaining:Math.max(0,limit-Number(row.used??0))+inviteRemaining,limit,inviteRemaining,
  ...(plan!=="Free"?{resetAt:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1)).toISOString()}:{}),
 };
}

export async function reserveAnalysis(accountId:string,plan:Plan,now:Date){
 const bucket=period(plan,now),limit=analysisLimit(plan),store=await db();
 const [slot]=await store.all(`INSERT INTO account_analysis_usage VALUES (?,?,1)
  ON CONFLICT(user_id,period) DO UPDATE SET used=used+1 WHERE used<? RETURNING used`,accountId,bucket,limit);
 if(slot)return ()=>store.run("UPDATE account_analysis_usage SET used=used-1 WHERE user_id=? AND period=? AND used>0",accountId,bucket);
 if(plan!=="Free")return null;
 const [invite]=await store.all("UPDATE account_starter_credits SET remaining=remaining-1 WHERE user_id=? AND remaining>0 RETURNING remaining",accountId);
 return invite?()=>store.run("UPDATE account_starter_credits SET remaining=remaining+1 WHERE user_id=?",accountId):null;
}
