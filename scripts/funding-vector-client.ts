import {mkdir} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {createClient} from "@libsql/client";

export async function openLocalFundingVectors(path=".radar/funding-vectors.sqlite"){
 const file=resolve(path);
 await mkdir(dirname(file),{recursive:true});
 return createClient({url:"file:"+file});
}
