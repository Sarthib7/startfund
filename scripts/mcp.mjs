import { createInterface } from "node:readline";
import { respond } from "./mcp-protocol.mjs";

const config={
 url:process.env.STARTFUND_URL||"http://127.0.0.1:3100",
 apiKey:process.env.STARTFUND_API_KEY,
 visitorCookieRef:{value:undefined},
 // Stdio is a single-user local bridge. Show operator tools here; the upstream
 // admin routes still decide whether STARTFUND_API_KEY may use them.
 admin:true,
};
const write=message=>process.stdout.write(JSON.stringify(message)+"\n");
for await (const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
 try{const reply=await respond(JSON.parse(line),config);if(reply)write(reply);}
 catch{write({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}});}
}
