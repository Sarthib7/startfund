import { parseJsonBytes, respond } from "./mcp-protocol.mjs";

const config={
 url:process.env.STARTFUND_URL||"http://127.0.0.1:3100",
 apiKey:process.env.STARTFUND_API_KEY,
 visitorCookieRef:{value:undefined},
 // Stdio is a single-user local bridge. Show operator tools here; the upstream
 // admin routes still decide whether STARTFUND_API_KEY may use them.
 admin:true,
};
const write=message=>process.stdout.write(JSON.stringify(message)+"\n");
async function* lines(stream){
 let pending=Buffer.alloc(0);
 for await(const chunk of stream){
  pending=Buffer.concat([pending,chunk]);
  let newline;
  while((newline=pending.indexOf(10))!==-1){
   yield pending.subarray(0,newline);
   pending=pending.subarray(newline+1);
  }
 }
 if(pending.length)yield pending;
}
const invalidJson={jsonrpc:"2.0",id:null,error:{code:-32700,message:"Invalid JSON"}};
for await(const line of lines(process.stdin)){
 const parsed=parseJsonBytes(line);
 if(!parsed.ok){write(invalidJson);continue;}
 const reply=await respond(parsed.value,config);
 if(reply)write(reply);
}
