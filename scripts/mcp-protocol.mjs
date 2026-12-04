const spec={name:"search_funding",description:"Search startup funding opportunities, evidence, and news/filing signals. Historical awards and filings are not open funding.",inputSchema:{
 type:"object",properties:{q:{type:"string",maxLength:120},source:{type:"string"},limit:{type:"integer",minimum:1,maximum:30}},additionalProperties:false
}};
const updateSpec={name:"get_funding_updates",description:"Read the Pro-only funding update journal. Requires a Pro bearer credential: in OAuth mode the adapter forwards the caller's own token, and in shared-secret and open modes it sends STARTFUND_API_KEY. limit caps journal rows scanned, not returned events. cursor is the sequence of the last scanned row. Rows skipped by the type filter and rows excluded as invalid or non-HTTPS still advance cursor. Keep paging while hasMore is true, even when events is empty. opportunity.deadline_changed events include newDeadline when recorded. Pro keys get 500 requests per UTC day with an 8-per-minute burst limit.",inputSchema:{
 type:"object",properties:{cursor:{type:"string",pattern:"^\\d+$"},limit:{type:"integer",minimum:1,maximum:100},type:{type:"string",enum:["opportunity.new","opportunity.deadline_changed","market.signal","market.regulatory_filing","signal.unknown"]}},additionalProperties:false
}};
const country={type:"string",pattern:"^[A-Za-z]{2}$"};
const subdivision={type:"string",pattern:"^[A-Za-z]{2}-[A-Za-z0-9]{1,3}$"};
const profile={type:"object",properties:{name:{type:"string"},description:{type:"string"},sector:{type:"string"},stage:{enum:["Idea","Pre-seed","Seed","Growth","Not sure"]},region:{enum:["US","DE","UK","EU","Other"]},regionExplicit:{type:"boolean"},companyCountry:country,developerCountries:{type:"array",items:country,maxItems:8},companySubdivision:subdivision,developerSubdivisions:{type:"array",items:subdivision,maxItems:8},traction:{enum:["Prototype","Pilot or users","Revenue"]},teamSize:{type:"integer",minimum:1,maximum:100000},raiseTarget:{type:"object",properties:{amount:{type:"number",exclusiveMinimum:0,maximum:1000000000},currency:{enum:["USD","EUR","GBP","INR","AUD","SGD","HKD"]}},required:["amount","currency"]},needs:{type:"array",items:{enum:["Grant","Tender","Accelerator","VC","Perks","Growth"]}}},required:["name","description","sector","stage","needs"]};
const reportSpec={name:"funding_report",description:"Return a funding report for a confirmed profile: shortlisted grants, accelerators and investors, the published amount for each, per-currency ranges with their basis, totals and source citations. Amounts are estimates from public data, not financial advice, and a missing amount stays null.",inputSchema:{
 type:"object",properties:{profile,query:{type:"string",maxLength:160},kind:{type:"string",enum:["Grant","Tender","Accelerator","VC","Perks","Growth"]},region:{type:"string",minLength:2,maxLength:2,pattern:"^[A-Za-z]{2}$"}},required:["profile"],additionalProperties:false
}};
const accountStateSpec={name:"get_account_state",description:"Read the signed-in account's plan, subscription status, analysis balance, and usage limits. Requires a browser-backed OAuth access token. Operator API keys are not account identities. Read-only and returns no secrets.",inputSchema:{
 type:"object",properties:{},additionalProperties:false
}};
// Operator-only tools. The remote gate accepts the admin bearer from
// MCP_ADMIN_TOKEN and forwards it upstream, where the admin routes check it.
// Public callers neither see nor invoke these tools.
const adminInviteSpec={name:"admin_create_invites",description:"Mint beta invite codes. Needs an admin bearer: set MCP_ADMIN_TOKEN on the MCP server to the app's RADAR_ADMIN_TOKEN and send it in Authorization. A normal user token is rejected: the admin route answers 404. count is 1 to 10 and defaults to 1. Returns {codes:[{code,expiresAt}],requested}.",inputSchema:{
 type:"object",properties:{count:{type:"integer",minimum:1,maximum:10}},additionalProperties:false
}};
const adminWaitlistSpec={name:"admin_list_applications",description:"List beta applications from the operator waitlist. Needs an admin bearer: set MCP_ADMIN_TOKEN on the MCP server to the app's RADAR_ADMIN_TOKEN and send it in Authorization. A normal user token is rejected: the admin route answers 404. Returns the entries array.",inputSchema:{
 type:"object",properties:{},additionalProperties:false
}};
const adminWhitelistSpec={name:"admin_whitelist_candidate",description:"Whitelist one email and mint its single-use invite. Sends the invite email when the app has a mail transport. Needs an admin bearer: set MCP_ADMIN_TOKEN on the MCP server to the app's RADAR_ADMIN_TOKEN and send it in Authorization. A normal user token is rejected: the admin route answers 404. Returns the admin route body unchanged.",inputSchema:{
 type:"object",properties:{email:{type:"string",maxLength:254}},required:["email"],additionalProperties:false
}};
export const adminSpecs=[adminInviteSpec,adminWaitlistSpec,adminWhitelistSpec];
export const publicSpecs=[spec,
 {name:"analyze_company",description:"Infer a draft profile from a public company website.",inputSchema:{type:"object",properties:{company:{type:"string",maxLength:240}},required:["company"]}},
 {name:"recommend",description:"Rank funding opportunities and return a project funding check. Ranges are estimates from public data, not financial advice.",inputSchema:{type:"object",properties:{profile},required:["profile"]}},
 {name:"builder_bundle",description:"Find official free tiers and startup credits.",inputSchema:{type:"object",properties:{profile}}},
 reportSpec,
 accountStateSpec,
 updateSpec,
];
export const specs=[...publicSpecs,...adminSpecs];
const visibleSpecs=config=>config?.admin?specs:publicSpecs;
const version="2025-11-25";
const supported=new Set([version,"2025-06-18","2025-03-26","2024-11-05"]);
const response=(id,value)=>({jsonrpc:"2.0",id,...value});
const adminHeaders=config=>({
 "x-startfund-client":"mcp",
 "content-type":"application/json",
 ...(config.apiKey?{authorization:`Bearer ${config.apiKey}`}:{}),
});
const adminFetch=async(config,path,init)=>{
 const r=await (config.fetchImpl??fetch)(new URL(path,config.url),{signal:AbortSignal.timeout(30000),headers:adminHeaders(config),...init});
 const body=await r.json().catch(()=>null);
 if(!r.ok)throw new Error(body?.error??`Startfund HTTP ${r.status}`);
 return body;
};
// Every admin call forwards config.apiKey, which is the verified admin bearer.
// Non-admin callers are stopped before this dispatch.
const adminCall=async(name,args,config)=>{
 const content=value=>({content:[{type:"text",text:JSON.stringify(value)}]});
 try{
  if(name===adminInviteSpec.name){
   const count=args?.count??1;
   if(!Number.isInteger(count)||count<1||count>10)throw new Error("count must be an integer from 1 to 10");
   const codes=[];
   for(let index=0;index<count;index+=1){
    const invite=await adminFetch(config,"/api/admin/invites",{method:"POST",body:"{}"});
    codes.push({code:invite?.code,expiresAt:invite?.expiresAt});
   }
   return content({codes,requested:count});
  }
  if(name===adminWaitlistSpec.name){
   const body=await adminFetch(config,"/api/admin/waitlist",{method:"GET"});
   return content(body?.entries??[]);
  }
  return content(await adminFetch(config,"/api/admin/whitelist",{method:"POST",body:JSON.stringify({email:args?.email})}));
 }catch(error){return {isError:true,content:[{type:"text",text:String(error?.message??error)}]};}
};
export async function respond(message,config){
 if(typeof message?.method!=="string"||message.jsonrpc!=="2.0")return response(message?.id??null,{error:{code:-32600,message:"Invalid request"}});
 if(!Object.hasOwn(message,"id"))return;
 const result=value=>response(message.id,{result:value});
 const error=(code,text)=>response(message.id,{error:{code,message:text}});
 switch(message.method){
  case "initialize":
   return result({protocolVersion:supported.has(message.params?.protocolVersion)?message.params.protocolVersion:version,capabilities:{tools:{}},serverInfo:{name:"startfund",version:"0.1.0"}});
  case "ping":return result({});
  case "tools/list":return result({tools:visibleSpecs(config)});
  case "tools/call":{
   const name=message.params?.name;
   if(!visibleSpecs(config).some(tool=>tool.name===name))return error(-32602,"Unknown tool");
   const args=message.params.arguments??{};
   if(adminSpecs.some(tool=>tool.name===name))return result(await adminCall(name,args,config));
   const catalog=name===spec.name, updates=name===updateSpec.name, report=name===reportSpec.name, account=name===accountStateSpec.name;
   try{
    const target=new URL(account?"/api/account/state":report?"/api/report":updates?"/api/agent/updates":catalog?"/api/catalog":"/api/assistant",config.url);
    if(catalog)for(const k of ["q","source","limit"])if(args[k]!==undefined)target.searchParams.set(k,String(args[k]));
    if(updates)for(const k of ["cursor","limit","type"])if(args[k]!==undefined)target.searchParams.set(k,String(args[k]));
    const headers={"x-startfund-client":"mcp"};
    if(config.apiKey)headers.authorization=`Bearer ${config.apiKey}`;
    const cookie=config.visitorCookieRef?.value;
    if(cookie)headers.cookie=cookie;
    if(!catalog&&!updates&&!account)headers["content-type"]="application/json";
    const r=await (config.fetchImpl??fetch)(target,{signal:AbortSignal.timeout(30000),headers,
     ...(catalog||updates||account?{}:{method:"POST",body:JSON.stringify(report?args:{...args,action:name})})});
    const setCookie=r.headers.getSetCookie().find(value=>value.startsWith("startfund-visitor="))?.split(";")[0];
    if(setCookie&&config.visitorCookieRef)config.visitorCookieRef.value=setCookie;
    if(!r.ok){
     const body=await r.json().catch(()=>null);
     throw new Error(body?.error??`Startfund HTTP ${r.status}`);
    }
    return result({content:[{type:"text",text:JSON.stringify(await r.json())}]});
   }catch(e){return result({isError:true,content:[{type:"text",text:String(e.message)}]});}
  }
  default:return error(-32601,"Method not found");
 }
}
