import { db } from "./database";

type JoinWaitlistInput={email:string;applyForBeta?:boolean};

export async function joinWaitlist({email,applyForBeta=false}:JoinWaitlistInput,now=Date.now()){
 const store=await db();
 const normalized=email.trim().toLowerCase();
 const joined=!!(await store.run("INSERT INTO waitlist_signups(email,created) VALUES (?,?) ON CONFLICT(email) DO NOTHING",normalized,now));
 // The first application wins: a repeat submission never moves the recorded time.
 if(applyForBeta)await store.run("INSERT INTO beta_applications(email,created,source) VALUES (?,?,'landing') ON CONFLICT(email) DO NOTHING",normalized,now);
 return {joined,applied:applyForBeta};
}

export type WaitlistState="waiting"|"applied"|"approved"|"joined";
export type WaitlistEntry={
 email:string;createdAt:string;applied:boolean;invited:boolean;joined:boolean;
 /** The funnel stage this person is at right now (see accessCounts). */
 state:WaitlistState;
};

const waitlistSelect=`SELECT p.email,
  s.created AS signup_created,a.created AS applied_created,w.created AS approved_created,
  (CASE WHEN u.id IS NOT NULL THEN 1 ELSE 0 END) AS joined
 FROM (
  SELECT email FROM waitlist_signups
  UNION SELECT email FROM beta_applications
  UNION SELECT email FROM beta_whitelist
 ) p
 LEFT JOIN waitlist_signups s ON s.email=p.email
 LEFT JOIN beta_applications a ON a.email=p.email
 LEFT JOIN beta_whitelist w ON w.email=p.email
 LEFT JOIN auth_user u ON u.email=p.email`;

function shapeWaitlistRow(row:Record<string,unknown>):WaitlistEntry{
 const applied=row.applied_created!=null,invited=row.approved_created!=null,joined=Number(row.joined)===1;
 const state:WaitlistState=joined?"joined":invited?"approved":applied?"applied":"waiting";
 const createdAt=Number(invited?row.approved_created:applied?row.applied_created:row.signup_created);
 return {email:String(row.email),createdAt:new Date(createdAt).toISOString(),applied,invited,joined,state};
}

export async function waitlistEntries(limit=200){
 const rows=await (await db()).all(`${waitlistSelect} ORDER BY COALESCE(w.created,a.created,s.created) DESC,p.email LIMIT ?`,limit);
 return rows.map(shapeWaitlistRow);
}

// A page of the waitlist for the operator console: every stage by default,
// or one stage with `state`. `total` is the count for that filter, used for
// paging once there are more than `limit` rows.
export async function waitlistPage({state,limit=200,offset=0}:{state?:WaitlistState;limit?:number;offset?:number}={}){
 const rows=(await (await db()).all(`${waitlistSelect} ORDER BY COALESCE(w.created,a.created,s.created) DESC,p.email`)).map(shapeWaitlistRow);
 const filtered=state?rows.filter(row=>row.state===state):rows;
 return {total:filtered.length,entries:filtered.slice(offset,offset+limit)};
}

// The four funnel stages shown at the top of the operator access page.
// Each person counts once, at their current stage: waiting (left an email,
// no beta request yet), applied (asked for the beta, not yet approved),
// approved (sent a code, no account yet) and joined (created an account).
export type AccessCounts={waiting:number;applied:number;approved:number;joined:number};
export async function accessCounts():Promise<AccessCounts>{
 const counts:AccessCounts={waiting:0,applied:0,approved:0,joined:0};
 for(const row of await (await db()).all(waitlistSelect))counts[shapeWaitlistRow(row).state]++;
 return counts;
}
