import assert from "node:assert/strict";
import test from "node:test";

Object.assign(process.env,{NODE_ENV:"test"});
process.env.RADAR_DB_PATH=":memory:";
process.env.BETTER_AUTH_URL="http://localhost:3100";
process.env.MCP_RESOURCE_URL="https://mcp.example.test/mcp";
process.env.STARTFUND_URL="https://startfund.test";
delete process.env.RADAR_API_KEYS;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.STRIPE_WEBHOOK_SECRET;
delete process.env.STRIPE_PRICE_ID;
delete process.env.STRIPE_PREMIUM_PRICE_ID;

const { accountAuth, mcpResource } = await import("../lib/accounts");
const { db } = await import("../lib/database");
const { GET: accountStateRoute } = await import("../app/api/account/state/route");
const { respond } = await import("../scripts/mcp-protocol.mjs");
const { validMcpOrigin } = await import("../mcp-server/server.mjs");

type Auth=NonNullable<Awaited<ReturnType<typeof accountAuth>>>;
async function mint(sub:string){
 const instance=await accountAuth();
 assert.ok(instance);
 const discovery=await instance.api.getOAuthServerConfig();
 const signed=await instance.api.signJWT({body:{payload:{iss:discovery.issuer,aud:mcpResource(),sub,scope:"mcp:tools"}}});
 return (signed as {token:string}).token;
}
const stateRequest=(token?:string)=>new Request("https://startfund.test/api/account/state",{
 headers:token?{authorization:`Bearer ${token}`}:{},
});

test("account state returns plan, subscription, analysis balance, and limits without exposing secrets",async()=>{
 const id="user_mcp_state",now=Date.now();
 const store=await db();
 await store.run("INSERT INTO account_registrations VALUES (?,?,?,?,?)","state_reg_hash","state@example.test",null,0,now+600_000);
 await store.run(`INSERT INTO auth_user (id,name,email,emailVerified,image,createdAt,updatedAt,registrationKey)
  VALUES (?,?,?,?,?,?,?,?)`,id,"State User","state@example.test",1,null,new Date(now).toISOString(),new Date(now).toISOString(),"state_reg_hash");
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,account_id) VALUES ('test','cus_state',?)",id);
 await store.run(`INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
  VALUES ('test','sub_state','cus_state','active','Pro',?)`,now);
 await store.run(`INSERT INTO billing_subscriptions_v2(stripe_mode,id,customer,status,tier,event_created)
  VALUES ('test','sub_state_old','cus_state','canceled','Premium',?)`,now+1000);
 process.env.STRIPE_SECRET_KEY="sk_test_state";
 process.env.STRIPE_WEBHOOK_SECRET="whsec_state";
 process.env.STRIPE_PRICE_ID="price_state_pro";
 process.env.STRIPE_PREMIUM_PRICE_ID="price_state_premium";
 try{
  const response=await accountStateRoute(stateRequest(await mint(id)));
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.authenticated,true);
  assert.equal(body.plan,"Pro");
  assert.equal(body.billing.enabled,true);
  assert.equal(body.billing.customer,true);
  assert.equal(body.billing.issued,false);
  assert.deepEqual(body.billing.subscription,{status:"active",tier:"Pro"});
  assert.equal(body.analysis.plan,"Pro");
  assert.equal(body.analysis.limit,10);
  assert.equal(body.analysis.remaining,10);
  assert.equal(body.limits.scan,50);
  assert.equal(body.limits.agent_updates,500);
  const serialized=JSON.stringify(body);
  for(const secret of ["cus_state","sub_state","sk_test_state","whsec_state"])assert.equal(serialized.includes(secret),false,`leaked ${secret}`);
 }finally{
  delete process.env.STRIPE_SECRET_KEY;
  delete process.env.STRIPE_WEBHOOK_SECRET;
  delete process.env.STRIPE_PRICE_ID;
  delete process.env.STRIPE_PREMIUM_PRICE_ID;
 }
});

test("account state rejects anonymous callers and non-account bearer keys",async()=>{
 assert.equal((await accountStateRoute(stateRequest())).status,401);
 process.env.RADAR_API_KEYS="operator-service-key-24chars-minimum";
 try{
  const response=await accountStateRoute(stateRequest("operator-service-key-24chars-minimum"));
  assert.equal(response.status,403);
  assert.match((await response.json()).error,/signed-in account/);
 }finally{delete process.env.RADAR_API_KEYS;}
});

test("public MCP callers see only public tools and admin callers see operator tools",async()=>{
 const config={url:"https://startfund.test"};
 const list=async (extra:Record<string,unknown>)=>((await respond({jsonrpc:"2.0",id:1,method:"tools/list"},{...config,...extra})) as any).result.tools.map((tool:{name:string})=>tool.name);
 const publicNames=await list({});
 assert.ok(publicNames.includes("get_account_state"));
 assert.equal(publicNames.some((name:string)=>name.startsWith("admin_")),false);
 const adminNames=await list({admin:true});
 assert.ok(adminNames.includes("admin_create_invites"));
 const denied=await respond({jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"admin_list_applications",arguments:{}}},config);
 assert.equal((denied as any).error.code,-32602);
});

test("the account state tool uses a bearer-backed GET upstream",async()=>{
 const calls:Array<{href:string,method:string,authorization:string|null,contentType:string|null}>=[];
 const reply=await respond({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"get_account_state",arguments:{}}},{
  url:"https://startfund.test",apiKey:"caller-token",fetchImpl:async(input:RequestInfo|URL,init?:RequestInit)=>{
   const headers=new Headers(init?.headers);
   calls.push({href:String(input),method:init?.method??"GET",authorization:headers.get("authorization"),contentType:headers.get("content-type")});
   return Response.json({authenticated:true,plan:"Free"});
  },
 });
 assert.equal((reply as any).result.isError,undefined);
 assert.deepEqual(calls,[{href:"https://startfund.test/api/account/state",method:"GET",authorization:"Bearer caller-token",contentType:null}]);
});

test("the MCP origin check accepts missing or same-origin headers and rejects foreign origins",()=>{
 const request=(origin?:string)=>({headers:{
  host:"mcp.example.test","x-forwarded-proto":"https",...(origin?{origin}:{})
 }});
 assert.equal(validMcpOrigin(request()),true);
 assert.equal(validMcpOrigin(request("https://mcp.example.test")),true);
 assert.equal(validMcpOrigin({headers:{host:"railway.internal","x-forwarded-proto":"https",origin:"https://mcp.example.test"}}),true);
 assert.equal(validMcpOrigin(request("https://evil.example.test")),false);
 assert.equal(validMcpOrigin({headers:{host:"evil.example.test","x-forwarded-proto":"https",origin:"https://evil.example.test"}},undefined,undefined),false,"a DNS-rebinding origin must not pass merely because it matches Host");
 assert.equal(validMcpOrigin({headers:{host:"localhost:8080",origin:"http://localhost:8080"}},undefined,undefined),true,"localhost browser use remains valid");
});
