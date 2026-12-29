import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {LoginForm,LoginSuccess} from "../app/login/login-form";

test("workspace layout exposes Send feedback for signed-in accounts",()=>{
 const layout=readFileSync(new URL("../app/(workspace)/layout.tsx",import.meta.url),"utf8");
 assert.match(layout,/SendFeedback/);
 assert.match(layout,/\{user&&<SendFeedback compact\/>\}/);
});

test("send-feedback posts to /api/feedback with consent",()=>{
 const source=readFileSync(new URL("../app/send-feedback.tsx",import.meta.url),"utf8");
 assert.match(source,/\/api\/feedback/);
 assert.match(source,/userConsent:true/);
 assert.match(source,/kind:"feedback"/);
 assert.equal(/Ironvale Technologies LLC/i.test(source),false);
});

test("login help is available before and after requesting a link",()=>{
 const form=renderToStaticMarkup(createElement(LoginForm,{next:"/app",inviteOnly:false}));
 const success=renderToStaticMarkup(createElement(LoginSuccess));
 assert.match(form,/Sign-in link missing\?/);
 assert.match(form,/mailto:hello@ironvale\.llc/);
 // LoginSuccess alone has no mailto; LoginForm wraps success with LoginHelp.
 assert.equal(/mailto:/.test(success),false);
 const page=readFileSync(new URL("../app/login/login-form.tsx",import.meta.url),"utf8");
 assert.match(page,/if\(sent\)return <><LoginSuccess\/><LoginHelp\/><\/>/);
});
