import {configureOperatorDatabase} from "../lib/database-target.mjs";
import {outcomeSources,type OutcomeSource} from "../lib/international-deployments";
import {crawlFundingOutcomes} from "../lib/scheduled-crawlers";

async function run(){
 const flags=process.argv.slice(2);
 if(flags.length!==1||flags[0]!=="--production")throw new Error("Usage: npx tsx scripts/funding-outcomes.ts --production");
 configureOperatorDatabase(flags);
 if(!process.env.TURSO_AUTH_TOKEN||!["libsql:","https:"].includes(URL.parse(process.env.TURSO_DATABASE_URL??"")?.protocol??""))
  throw new Error("--production requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.");
 for(const source of Object.keys(outcomeSources) as OutcomeSource[]){
  const status=await crawlFundingOutcomes(source);
  console.log(JSON.stringify({source,status}));
  if(status!=="ok"){
   process.exitCode=1;
   return;
  }
 }
}

run().catch(error=>{
 console.error(error instanceof Error&&/^(Usage:|--production requires|Tests cannot opt in)/.test(error.message)
  ?error.message:"International funding refresh failed");
 process.exitCode=1;
});
