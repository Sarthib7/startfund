// Database-side export for the browser link render job. Runs with DB secrets and writes only
// URLs and their quotes; the render job reads that file and never sees a database credential.
import {writeFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {exportBrowserLinkTargets} from "../lib/link-checks";

export async function main([path]:string[]):Promise<number>{
 if(!path){console.error("Usage: npx tsx scripts/export-link-targets.ts <targets>");return 2;}
 const limit=process.env.LINK_TARGET_CAP?Number(process.env.LINK_TARGET_CAP):undefined;
 const list=await exportBrowserLinkTargets(limit===undefined?{}:{limit});
 writeFileSync(path,JSON.stringify(list));
 console.log(`Exported ${list.targets.length} browser link targets`);
 return 0;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{console.error(error instanceof Error?error.message:"Export failed");process.exitCode=1;});
