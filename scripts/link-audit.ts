import {pathToFileURL} from "node:url";
import {linkHealth} from "../lib/link-checks";

const usage=`Usage: npx tsx scripts/link-audit.ts [--help]

Print a read-only JSON snapshot of link health for the configured database.
Makes no network calls and does not modify the database.

Options:
  --help   Show this help message`;

export async function main(args:string[]):Promise<number>{
 if(args.includes("--help")){console.log(usage);return 0;}
 try{
  console.log(JSON.stringify(await linkHealth(),null,2));
  return 0;
 }catch(error){
  console.error(error instanceof Error?error.message:"Link audit failed");
  return 1;
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main(process.argv.slice(2)).then(code=>{process.exitCode=code;},error=>{console.error(error instanceof Error?error.message:"Link audit failed");process.exitCode=1;});
