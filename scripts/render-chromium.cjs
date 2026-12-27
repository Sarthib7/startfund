// Runs inside the browser container (passed as `node -e`), never on the host. Loads one URL in
// headless Chromium over a DevTools pipe (no port), waits for a selector and prints {status,url,html}.
// --no-sandbox: Chromium's own sandbox needs privileges the container drops; the container is the boundary.
const {spawn}=require("node:child_process"),{globSync}=require("node:fs");
const [,url,agent,ready]=process.argv;
const chrome=spawn(globSync("/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell")[0],
 ["--no-sandbox","--disable-dev-shm-usage","--disable-gpu","--no-first-run","--user-data-dir=/tmp/profile","--remote-debugging-pipe","--user-agent="+agent],
 {stdio:["ignore","ignore","ignore","pipe","pipe"]});
const calls=new Map(),sleep=ms=>new Promise(done=>setTimeout(done,ms));
let last=0,buffer="",status=0,frame;
const send=(method,params={},sessionId)=>new Promise((ok,fail)=>{
 calls.set(++last,{ok,fail});chrome.stdio[3].write(JSON.stringify({id:last,method,params,sessionId})+"\0");
});
chrome.stdio[4].setEncoding("utf8").on("data",chunk=>{
 const messages=(buffer+=chunk).split("\0");buffer=messages.pop();
 for(const message of messages){
  const {id,result,error,method,params}=JSON.parse(message);
  if(id){const {ok,fail}=calls.get(id);calls.delete(id);if(error)fail(new Error(error.message));else ok(result);}
  else if(method==="Network.responseReceived"&&params.type==="Document"&&params.frameId===frame)status=params.response.status;
 }
});
(async()=>{
 const {targetId}=await send("Target.createTarget",{url:"about:blank"});
 const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
 const evaluate=async expression=>(await send("Runtime.evaluate",{expression,returnByValue:true},sessionId)).result.value;
 frame=targetId;
 await send("Network.enable",{},sessionId);
 const {errorText}=await send("Page.navigate",{url},sessionId);
 if(errorText)throw new Error(errorText);
 for(let tries=0;tries<100&&!await evaluate(`!!document.querySelector(${JSON.stringify(ready)})`);tries++)await sleep(250);
 await sleep(1000);
 const [href,html]=await evaluate("[location.href,document.documentElement.outerHTML]");
 process.stdout.write(JSON.stringify({status,url:href,html}),()=>{chrome.kill("SIGKILL");process.exit(0);});
})().catch(()=>{chrome.kill("SIGKILL");process.exit(1);});
