import { pathToFileURL } from "node:url";
import { sweepExpiredOpportunities } from "../lib/expiry-sweep";

const usage = `Usage: npx tsx scripts/expiry-sweep.ts

Sweeps every live opportunity in the database, archives Closed listings as expired,
reopens archived listings that are no longer Closed, and prints the JSON result.`;

export async function main(argv: string[]): Promise<number> {
  if (argv.includes("--help") || argv.includes("-h")) {
    console.log(usage);
    return 0;
  }
  try {
    const result = await sweepExpiredOpportunities();
    console.log(JSON.stringify(result, null, 2));
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.stack ?? error.message : String(error));
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).then(code => { process.exitCode = code; });
