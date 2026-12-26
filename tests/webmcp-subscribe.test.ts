import assert from "node:assert/strict";
import test from "node:test";
import {registerSubscribeTool,webmcpAvailable,type ModelContextLike,type SubscribeTool,type SubscribeToolContext} from "../app/pricing/webmcp";

type State={enabled:boolean;signedIn:boolean;pro:boolean;premiumEnabled:boolean;plan:"Free"|"Pro"|"Premium"};
const readyState:State={enabled:true,signedIn:true,pro:false,premiumEnabled:true,plan:"Free"};

function fakeModelContext(){
 const captured:{tool:SubscribeTool;options?:{signal?:AbortSignal}}[]=[];
 const modelContext:ModelContextLike={registerTool:(tool,options)=>{captured.push({tool,options});return Promise.resolve();}};
 return {modelContext,captured};
}

function harness(state:State|undefined,overrides:Partial<{confirm:boolean;checkout:{url?:string;error?:string}}>={}){
 const confirmCalls:("Pro"|"Premium")[]=[];
 const checkoutCalls:("Pro"|"Premium")[]=[];
 const ctx:SubscribeToolContext={
  getState:()=>state,
  requestConfirm:async plan=>{confirmCalls.push(plan);return overrides.confirm??true;},
  startCheckout:async plan=>{checkoutCalls.push(plan);return overrides.checkout??{url:`https://checkout.stripe.com/pay/${plan.toLowerCase()}`};},
 };
 return {ctx,confirmCalls,checkoutCalls};
}

async function registered(state:State|undefined,overrides:Parameters<typeof harness>[1]={}){
 const {modelContext,captured}=fakeModelContext();
 const {ctx,confirmCalls,checkoutCalls}=harness(state,overrides);
 await registerSubscribeTool(modelContext,ctx);
 assert.equal(captured.length,1,"registers exactly one tool");
 return {tool:captured[0].tool,confirmCalls,checkoutCalls};
}

test("webmcpAvailable detects document.modelContext.registerTool only",()=>{
 assert.equal(webmcpAvailable({}),false);
 assert.equal(webmcpAvailable({modelContext:null}),false);
 assert.equal(webmcpAvailable({modelContext:{}}),false);
 assert.equal(webmcpAvailable({modelContext:{registerTool:()=>{}}}),true);
 assert.equal(webmcpAvailable(undefined),false);
});

test("registerSubscribeTool registers startfund_subscribe with the frozen contract",async()=>{
 const {modelContext,captured}=fakeModelContext();
 const {ctx}=harness(readyState);
 const controller=new AbortController();
 await registerSubscribeTool(modelContext,ctx,{signal:controller.signal});
 assert.equal(captured.length,1);
 const {tool,options}=captured[0];
 assert.equal(tool.name,"startfund_subscribe");
 assert.equal(tool.annotations.consequentialHint,true);
 assert.equal(tool.annotations.readOnlyHint,false);
 assert.equal(tool.annotations.untrustedContentHint,false);
 assert.deepEqual(tool.inputSchema.properties.plan.enum,["Pro","Premium"]);
 assert.equal(tool.inputSchema.type,"object");
 assert.equal(options?.signal,controller.signal,"AbortSignal passes through to registerTool");
 assert.match(tool.description,/confirm/i);
 assert.match(tool.description,/Stripe/i);
});

test("execute confirms with the human, then opens Stripe checkout and returns the url",async()=>{
 const {tool,confirmCalls,checkoutCalls}=await registered(readyState);
 const result=await tool.execute({plan:"Premium"});
 assert.deepEqual(confirmCalls,["Premium"]);
 assert.deepEqual(checkoutCalls,["Premium"]);
 assert.equal(typeof result,"string");
 assert.ok(result.includes("https://checkout.stripe.com/pay/premium"),`result carries the url: ${result}`);
});

test("execute without confirmation never calls checkout and reports cancellation",async()=>{
 const {tool,confirmCalls,checkoutCalls}=await registered(readyState,{confirm:false});
 const result=await tool.execute({plan:"Pro"});
 assert.deepEqual(confirmCalls,["Pro"]);
 assert.deepEqual(checkoutCalls,[],"startCheckout must not run when the human cancels");
 assert.match(result,/cancelled/i);
});

test("execute defaults to Pro when the agent omits the plan",async()=>{
 const {tool,confirmCalls,checkoutCalls}=await registered(readyState);
 await tool.execute({});
 assert.deepEqual(confirmCalls,["Pro"]);
 assert.deepEqual(checkoutCalls,["Pro"]);
});

test("execute before billing status loads asks to retry without confirming",async()=>{
 const {tool,confirmCalls,checkoutCalls}=await registered(undefined);
 const result=await tool.execute({plan:"Pro"});
 assert.match(result,/try again/i);
 assert.deepEqual(confirmCalls,[]);
 assert.deepEqual(checkoutCalls,[]);
});

test("execute on a billing-disabled deployment explains without confirming",async()=>{
 const {tool,confirmCalls}=await registered({...readyState,enabled:false});
 const result=await tool.execute({});
 assert.match(result,/unavailable/i);
 assert.deepEqual(confirmCalls,[]);
});

test("execute for a signed-out visitor asks them to sign in",async()=>{
 const {tool,confirmCalls}=await registered({...readyState,signedIn:false});
 const result=await tool.execute({});
 assert.match(result,/sign in/i);
 assert.deepEqual(confirmCalls,[]);
});

test("execute for an existing subscriber names the active plan",async()=>{
 const {tool,confirmCalls}=await registered({...readyState,pro:true,plan:"Pro"});
 const result=await tool.execute({});
 assert.match(result,/already/i);
 assert.match(result,/Pro/);
 assert.deepEqual(confirmCalls,[]);
});

test("execute refuses Premium when premium upgrades are disabled",async()=>{
 const {tool,confirmCalls}=await registered({...readyState,premiumEnabled:false});
 const result=await tool.execute({plan:"Premium"});
 assert.match(result,/Premium/);
 assert.match(result,/not available|unavailable/i);
 assert.deepEqual(confirmCalls,[]);
});

test("execute surfaces a checkout error string",async()=>{
 const {tool}=await registered(readyState,{checkout:{error:"No valid payment method types"}});
 const result=await tool.execute({plan:"Pro"});
 assert.match(result,/No valid payment method types/);
});

test("an unsupported plan string never reaches the confirm card",async()=>{
 const {tool,confirmCalls,checkoutCalls}=await registered(readyState);
 const injected={plan:"Enterprise; DROP TABLE"} as unknown as {plan:"Pro"};
 const result=await tool.execute(injected);
 assert.match(result,/Unsupported plan/i);
 assert.deepEqual(confirmCalls,[],"requestConfirm must not run for an unsupported plan");
 assert.deepEqual(checkoutCalls,[],"startCheckout must not run for an unsupported plan");
});
