import {setTimeout as delay} from "node:timers/promises";
import {configureOperatorDatabase} from "../lib/database-target.mjs";
import {collectFederalDeployments,saveFederalDeployments,usaSpendingOrigin} from "../lib/funding-deployments";
import {reader} from "../lib/transport";
import {savePublishedTrackEvidence} from "../lib/published-track-evidence";
import {rebuildFunderMoney} from "../lib/funder-money";

async function run(){
 const flags=process.argv.slice(2);
 const shared=configureOperatorDatabase(flags);
 if(!shared&&!process.env.RADAR_DB_PATH)throw new Error("Set RADAR_DB_PATH for local runs.");
 if(shared&&(!process.env.TURSO_AUTH_TOKEN||!["libsql:","https:"].includes(URL.parse(process.env.TURSO_DATABASE_URL??"")?.protocol??"")))
  throw new Error("--production requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
 const now=new Date().toISOString(),through=flags.find(arg=>!arg.startsWith("--"))??now.slice(0,10);
 const read=reader({contact:process.env.RADAR_SOURCE_CONTACT,maxBytes:1024*1024});
 let next=0;
 const awards=await collectFederalDeployments(async(url,init)=>{
  if(new URL(url).origin!==usaSpendingOrigin)throw new Error("Unexpected deployment source");
  await delay(Math.max(0,next-Date.now()));
  try{return await read(url,{...init,redirect:"error"});}
  finally{next=Date.now()+650;}
 },through);
 if(!awards.length)throw new Error("No joined federal awards; existing deployment rollups left unchanged");
 await saveFederalDeployments(awards,now);
 await savePublishedTrackEvidence();
 const money=await rebuildFunderMoney();
 console.log(JSON.stringify({through,awards:awards.length,programs:Object.fromEntries(Object.entries(Object.groupBy(awards,row=>row.funderId))
  .map(([id,rows])=>[id,rows?.length??0])),money}));
}

run().catch(error=>{console.error(error instanceof Error?error.message:"Deployment import failed");process.exitCode=1;});
