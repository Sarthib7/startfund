import assert from "node:assert/strict";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {AgentAnalysis} from "../app/agent-analysis";
import Dashboard from "../app/dashboard";
import {demo} from "../lib/domain";

test("Haiku analysis offers sign-in rather than a model request to legacy visitors",()=>{
 const render=(signedIn:boolean)=>renderToStaticMarkup(createElement(AgentAnalysis,{scanId:"scan",hidden:false,signedIn}));
 const legacy=render(false);
 assert.match(legacy,/<a href="\/login">Sign in to analyze<\/a>/);
 assert.doesNotMatch(legacy,/<button|Analyze with Haiku/);
 const account=render(true);
 assert.match(account,/<button[^>]*>Analyze with Haiku<\/button>/);
 assert.doesNotMatch(account,/Sign in to analyze/);
});

test("a new account shows its starter balance before the first scan",()=>{
 const now="2026-11-25T12:00:00Z";
 const html=renderToStaticMarkup(createElement(Dashboard,{initialProfile:demo,initialRadar:{matches:[],warnings:[],scannedAt:now},
  initialSample:true,initialNow:now,signedIn:true,initialStarterCredits:10}));
 assert.match(html,/10 starter analyses remaining/);
 assert.doesNotMatch(html,/Analyze with Haiku/);
});
