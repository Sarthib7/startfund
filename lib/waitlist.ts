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

export async function waitlistEntries(limit=200){
 const rows=await (await db()).all(`SELECT signups.email,signups.created,applications.created AS applied,whitelist.email AS whitelisted
  FROM waitlist_signups AS signups
  LEFT JOIN beta_applications AS applications ON applications.email=signups.email
  LEFT JOIN beta_whitelist AS whitelist ON whitelist.email=signups.email
  ORDER BY signups.created DESC,signups.email LIMIT ?`,limit);
 return rows.map(row=>({
  email:String(row.email),
  createdAt:new Date(Number(row.created)).toISOString(),
  applied:row.applied!=null,
  invited:row.whitelisted!=null,
 }));
}
