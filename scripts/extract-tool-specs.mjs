import { readFileSync, writeFileSync } from "node:fs";
import { adminSpecs, publicSpecs } from "./mcp-protocol.mjs";

const target=new URL("../crates/startfund-mcp/assets/tool-specs.json",import.meta.url);
const rendered=`${JSON.stringify({public:publicSpecs,admin:adminSpecs},null,2)}\n`;
if(process.argv.includes("--check")){
 const current=readFileSync(target,"utf8");
 if(current!==rendered){
  console.error("crates/startfund-mcp/assets/tool-specs.json is stale; run node scripts/extract-tool-specs.mjs");
  process.exit(1);
 }
 console.log(`tool specs current: ${publicSpecs.length} public and ${adminSpecs.length} admin`);
}else{
 writeFileSync(target,rendered);
 console.log(`wrote ${publicSpecs.length} public and ${adminSpecs.length} admin tool specs`);
}
