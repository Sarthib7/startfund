import {setTimeout as delay} from "node:timers/promises";
import {collectFederalDeployments,saveFederalDeployments,usaSpendingOrigin} from "../lib/funding-deployments";
import {reader} from "../lib/transport";
import {savePublishedTrackEvidence} from "../lib/published-track-evidence";

async function run(){
 const shared=process.env.TURSO_DATABASE_URL||process.env.TURSO_AUTH_TOKEN||process.env.VERCEL;
 const flags=process.argv.slice(2);
 if(shared?!flags.includes("--write-shared"):!process.env.RADAR_DB_PATH)
  throw new Error("Set RADAR_DB_PATH for local runs; shared storage requires the explicit --write-shared flag");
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
 console.log(JSON.stringify({through,awards:awards.length,programs:Object.fromEntries(Object.entries(Object.groupBy(awards,row=>row.funderId))
  .map(([id,rows])=>[id,rows?.length??0]))}));
}

run().catch(error=>{console.error(error instanceof Error?error.message:"Deployment import failed");process.exitCode=1;});
