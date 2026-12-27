import { isUtf8 } from "node:buffer";
const spec={name:"search_funding",description:"Search startup funding opportunities, evidence, and news/filing signals. Historical awards and filings are not open funding.",inputSchema:{
 type:"object",properties:{q:{type:"string",maxLength:120},source:{type:"string"},limit:{type:"integer",minimum:1,maximum:30}},additionalProperties:false
}};
const updateSpec={name:"get_funding_updates",description:"Read the funding update journal. In OAuth mode the adapter forwards the caller's own token and the account plan quota applies (Free: 10 per UTC day, Pro: 500); in shared-secret and open modes it sends STARTFUND_API_KEY, a Pro agency credential. limit caps journal rows scanned, not returned events. cursor is the sequence of the last scanned row. Rows skipped by the type filter and rows excluded as invalid or non-HTTPS still advance cursor. Keep paging while hasMore is true, even when events is empty. opportunity.deadline_changed events include newDeadline when recorded. The burst limit is 8 per minute.",inputSchema:{
 type:"object",properties:{cursor:{type:"string",pattern:"^\\d+$"},limit:{type:"integer",minimum:1,maximum:100},type:{type:"string",enum:["opportunity.new","opportunity.deadline_changed","market.signal","market.regulatory_filing","funder.new","funder.status_changed","signal.unknown"]}},additionalProperties:false
}};
const country={type:"string",pattern:"^[A-Za-z]{2}$"};
const subdivision={type:"string",pattern:"^[A-Za-z]{2}-[A-Za-z0-9]{1,3}$"};
const profile={type:"object",properties:{name:{type:"string"},description:{type:"string"},sector:{type:"string"},stage:{enum:["Idea","Pre-seed","Seed","Growth","Not sure"]},region:{enum:["US","DE","UK","EU","Other"]},regionExplicit:{type:"boolean"},companyCountry:country,developerCountries:{type:"array",items:country,maxItems:8},companySubdivision:subdivision,developerSubdivisions:{type:"array",items:subdivision,maxItems:8},traction:{enum:["Prototype","Pilot or users","Revenue"]},teamSize:{type:"integer",minimum:1,maximum:100000},raiseTarget:{type:"object",properties:{amount:{type:"number",exclusiveMinimum:0,maximum:1000000000},currency:{enum:["USD","EUR","GBP","INR","AUD","SGD","HKD"]}},required:["amount","currency"],additionalProperties:false},needs:{type:"array",items:{enum:["Grant","Tender","Accelerator","VC","Perks","Growth"]}}},required:["name","description","sector","stage","needs"],additionalProperties:false};
const reportSpec={name:"funding_report",description:"Return a funding report for a confirmed profile: shortlisted grants, accelerators and investors, the published amount for each, per-currency ranges with their basis, totals and source citations. Amounts are estimates from public data, not financial advice, and a missing amount stays null. The default returns the same report twice, as report data and as markdown text: set format to json or markdown to get one and halve the response.",inputSchema:{
 type:"object",properties:{profile,query:{type:"string",maxLength:160},kind:{type:"string",enum:["Grant","Tender","Accelerator","VC","Perks","Growth"]},region:{type:"string",minLength:2,maxLength:2,pattern:"^[A-Za-z]{2}$"},format:{type:"string",enum:["both","json","markdown"]}},required:["profile"],additionalProperties:false
}};
const accountStateSpec={name:"get_account_state",description:"Read the signed-in account's plan, subscription status, analysis balance, and usage limits. Requires a browser-backed OAuth access token. Operator API keys are not account identities. Read-only and returns no secrets.",inputSchema:{
 type:"object",properties:{},additionalProperties:false
}};
const draftSpec={name:"draft_outreach",description:"Draft outreach for one ranked listing: why it fits, a subject line, and a body. Pass the same confirmed profile used for recommend and the id of a listing from its matches, or an id returned by search_funding. The scan behind the draft is the same coalesced scan recommend uses; catalog ids are resolved against your plan's visible listings. Uses the caller's draft quota and uses scan quota if it must run a new scan. The draft is a template unless the caller is a non-Free signed-in account and the agent is configured.",inputSchema:{
 type:"object",properties:{profile,id:{type:"string",minLength:1,maxLength:160}},required:["profile","id"],additionalProperties:false
}};
const shareSpec={name:"share_report",description:"Create a public read-only report snapshot for a confirmed profile and return its path. The snapshot includes the company name, sector, region, stage and source-linked top matches, but not email or profile notes. Anyone with the URL can view it. Uses the caller's scan quota. If the response is lost or times out, retry promptly with the same profile and credentials (or the same anonymous visitor cookie) to recover a saved link without charging again. Anonymous callers without a visitor cookie need a requestId for recovery. Optionally pass a new random UUID v4 requestId to make a distinct share or recover it beyond the short retry window; reuse that ID with the same profile when retrying.",inputSchema:{
 type:"object",properties:{profile,requestId:{type:"string",format:"uuid"}},required:["profile"],additionalProperties:false
}};
const suggestionSpec={name:"suggest_opportunity",description:"Suggest a funding opportunity for operator review. Only approved records feed the catalog and ranking, so a successful call means the suggestion is pending, not listed. url must be the official HTTPS page without credentials. deadline is an ISO date or an empty string. amount is null when unknown. email is optional contact for the operator and is never echoed back.",inputSchema:{
 type:"object",properties:{
  type:{enum:["Accelerator","VC","Grant","Other"]},
  name:{type:"string",minLength:1,maxLength:120},
  url:{type:"string",maxLength:500,pattern:"^https://"},
  region:{enum:["Global","US","EU","DE","UK"]},
  deadline:{type:"string",pattern:"^\\d{4}-\\d{2}-\\d{2}$|^$"},
  amount:{type:["number","null"],exclusiveMinimum:0,maximum:1000000000000},
  currency:{enum:["USD","EUR","GBP","INR","AUD","SGD"]},
  description:{type:"string",minLength:1,maxLength:600},
  email:{type:"string",maxLength:254},
 },required:["type","name","url","region","deadline","amount","currency","description"],additionalProperties:false
}};
const feedbackSpec={name:"submit_feedback",description:"Submit product feedback, a listing dispute, or a bug ticket to the operator. Before calling, obtain the user's explicit consent and pass userConsent:true; without it the call is rejected. Never include personal data in message — the ticket is bound to the authenticated account automatically. kind=feedback is product or data commentary; kind=dispute challenges a specific listing, pass its page as relatedUrl; kind=ticket reports something broken, optionally with severity. The response contains a ticketId to relay to the user. Free 5/day, Pro 20/day, burst 3 per minute.",inputSchema:{
 type:"object",properties:{
  kind:{enum:["feedback","dispute","ticket"]},
  message:{type:"string",minLength:1,maxLength:4000},
  relatedUrl:{type:"string",maxLength:500},
  severity:{enum:["low","medium","high"]},
  userConsent:{type:"boolean"},
 },required:["kind","message","userConsent"],additionalProperties:false
}};
const deliverySpec={name:"update_delivery_preferences",description:"Set the signed-in account's newsletter and funding alert preferences. Requires a Premium account reached through a browser-backed OAuth access token; other callers receive a 403. Set weeklyDigest and alertFrequency to off values to unsubscribe from everything. Returns the saved preferences. Delivery itself needs operator mail configuration; a saved preference is not a delivery guarantee.",inputSchema:{
 type:"object",properties:{
  weeklyDigest:{type:"boolean"},
  alertFrequency:{enum:["off","daily","weekly"]},
  topics:{type:"array",items:{type:"string",minLength:1,maxLength:80},maxItems:10},
  regions:{type:"array",items:{enum:["US","DE","UK","EU","Other"]},maxItems:5},
 },required:["weeklyDigest","alertFrequency","topics","regions"],additionalProperties:false
}};
const createCheckoutSpec={name:"create_checkout",description:"Create a Stripe-hosted checkout URL for the signed-in account's monthly subscription; plan defaults to Pro. This call charges nothing itself: a human must open the returned url and complete payment in the browser before the plan changes. Requires the account's OAuth access token; operator API keys are not account identities. A 409 means the account already has a paid plan or an unfinished checkout. When payments are disabled the call returns a 503 with a do-not-retry message; do not retry until the operator enables payments.",inputSchema:{
 type:"object",properties:{plan:{type:"string",enum:["Pro","Premium"]}},additionalProperties:false
}};
const getBillingStatusSpec={name:"get_billing_status",description:"Read the signed-in account's billing status: current plan, subscription state, whether a Pro API key was issued, the published plan prices, and whether Premium is offered. Requires the account's OAuth access token; operator API keys are not account identities. Read-only: it queries the app database, calls no payment provider, charges nothing, and returns no customer or account identifiers.",inputSchema:{
 type:"object",properties:{},additionalProperties:false
}};
// Write tools whose upstream is not the assistant action dispatch. The body
// mapper shapes the upstream JSON; everything else posts {...args,action}.
const postOverrides={
 [suggestionSpec.name]:{path:"/api/suggestions",body:args=>args},
 [feedbackSpec.name]:{path:"/api/feedback",body:args=>args},
 [deliverySpec.name]:{path:"/api/digest",body:args=>({action:"preferences",preferences:args})},
 [createCheckoutSpec.name]:{path:"/api/account/checkout",body:args=>args},
};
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
 {name:"analyze_company",description:"Infer a draft profile from a public company website.",inputSchema:{type:"object",properties:{company:{type:"string",maxLength:240}},required:["company"],additionalProperties:false}},
 {name:"recommend",description:"Rank funding opportunities and return a project funding check. Ranges are estimates from public data, not financial advice.",inputSchema:{type:"object",properties:{profile},required:["profile"],additionalProperties:false}},
 {name:"builder_bundle",description:"Find official free tiers and startup credits.",inputSchema:{type:"object",properties:{profile},additionalProperties:false}},
 reportSpec,
 accountStateSpec,
 updateSpec,
 draftSpec,
 shareSpec,
 suggestionSpec,
 feedbackSpec,
 deliverySpec,
 createCheckoutSpec,
 getBillingStatusSpec,
];
export const specs=[...publicSpecs,...adminSpecs];
const visibleSpecs=config=>config?.admin?specs:publicSpecs;
const version="2025-11-25";
const supported=new Set([version,"2025-06-18","2025-03-26","2024-11-05"]);
const objectValue=value=>typeof value==="object"&&value!==null&&!Array.isArray(value);
const depthExceeded=bytes=>{
 let depth=0,inString=false,escaped=false;
 for(const byte of bytes){
  if(inString){
   if(escaped)escaped=false;
   else if(byte===0x5c)escaped=true;
   else if(byte===0x22)inString=false;
   continue;
  }
  if(byte===0x22){inString=true;continue;}
  if(byte===0x7b||byte===0x5b){
   depth+=1;
   if(depth>=128)return true;
   continue;
  }
  if((byte===0x7d||byte===0x5d)&&depth>0)depth-=1;
 }
 return false;
};
export const parseJsonBytes=bytes=>{
 if(!isUtf8(bytes)||depthExceeded(bytes))return {ok:false};
 try{return {ok:true,value:JSON.parse(bytes.toString("utf8"))};}
 catch{return {ok:false};}
};
const typeMatches=(value,type)=>{
 if(type==="string")return typeof value==="string";
 if(type==="number")return typeof value==="number"&&Number.isFinite(value);
 if(type==="integer")return Number.isInteger(value);
 if(type==="boolean")return typeof value==="boolean";
 if(type==="array")return Array.isArray(value);
 if(type==="object")return objectValue(value);
 if(type==="null")return value===null;
 return false;
};
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validSchema=(value,schema)=>{
 const types=schema.type===undefined?[]:Array.isArray(schema.type)?schema.type:[schema.type];
 if(types.length&&!types.some(type=>typeMatches(value,type)))return false;
 if(Array.isArray(schema.enum)&&!schema.enum.includes(value))return false;
 if(typeof value==="string"){
  const length=[...value].length;
  if(schema.minLength!==undefined&&length<schema.minLength)return false;
  if(schema.maxLength!==undefined&&length>schema.maxLength)return false;
  if(schema.pattern!==undefined&&!new RegExp(schema.pattern).test(value))return false;
  if(schema.format==="uuid"&&!uuidPattern.test(value))return false;
 }
 if(typeof value==="number"){
  if(schema.minimum!==undefined&&value<schema.minimum)return false;
  if(schema.maximum!==undefined&&value>schema.maximum)return false;
  if(schema.exclusiveMinimum!==undefined&&value<=schema.exclusiveMinimum)return false;
 }
 if(objectValue(value)){
  const properties=schema.properties??{};
  for(const key of schema.required??[])if(!Object.hasOwn(value,key))return false;
  if(schema.additionalProperties===false)for(const key of Object.keys(value))if(!Object.hasOwn(properties,key))return false;
  for(const [key,child] of Object.entries(properties))if(Object.hasOwn(value,key)&&!validSchema(value[key],child))return false;
 }
 if(Array.isArray(value)){
  if(schema.maxItems!==undefined&&value.length>schema.maxItems)return false;
  if(schema.items!==undefined)for(const item of value)if(!validSchema(item,schema.items))return false;
 }
 return true;
};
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
   const params=message.params;
   if(params!==undefined&&!objectValue(params))return error(-32602,"Invalid params");
   if(params&&(params._meta!==undefined&&!objectValue(params._meta)||params.inputResponses!==undefined&&!objectValue(params.inputResponses)||params.requestState!==undefined&&typeof params.requestState!=="string"))return error(-32602,"Invalid params");
   const name=params?.name;
   const tool=visibleSpecs(config).find(candidate=>candidate.name===name);
   if(!tool)return error(-32602,"Unknown tool");
   const given=params?.arguments;
   if(given!==undefined&&!objectValue(given))return error(-32602,"Invalid params");
   const args=given??{};
   if(!validSchema(args,tool.inputSchema))return error(-32602,"Invalid params");
   if(adminSpecs.some(tool=>tool.name===name))return result(await adminCall(name,args,config));
   const catalog=name===spec.name, updates=name===updateSpec.name, report=name===reportSpec.name, account=name===accountStateSpec.name, billing=name===getBillingStatusSpec.name;
   const override=postOverrides[name];
   try{
    const target=new URL(billing?"/api/account/billing":account?"/api/account/state":report?"/api/report":updates?"/api/agent/updates":catalog?"/api/catalog":override?.path??"/api/assistant",config.url);
    if(catalog)for(const k of ["q","source","limit"])if(args[k]!==undefined)target.searchParams.set(k,String(args[k]));
    if(updates)for(const k of ["cursor","limit","type"])if(args[k]!==undefined)target.searchParams.set(k,String(args[k]));
    const headers={"x-startfund-client":"mcp"};
    if(config.apiKey)headers.authorization=`Bearer ${config.apiKey}`;
    const cookie=config.visitorCookieRef?.value;
    if(cookie)headers.cookie=cookie;
    if(!catalog&&!updates&&!account&&!billing)headers["content-type"]="application/json";
    const r=await (config.fetchImpl??fetch)(target,{signal:AbortSignal.timeout(30000),headers,
     ...(catalog||updates||account||billing?{}:{method:"POST",body:JSON.stringify(report?args:override?override.body(args):{...args,action:name})})});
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
