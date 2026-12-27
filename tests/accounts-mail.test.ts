import assert from "node:assert/strict";
import test from "node:test";
import { signInMail, signInSubject } from "../lib/accounts";

test("the sign-in mail content matches the spec: subject, title, button, expiry, once, plain link, disclaimer",()=>{
 assert.equal(signInSubject,"Your Startfund sign-in link");
 const url="https://startfund.test/api/auth/magic-link/verify?token=abc123";
 const {html,text}=signInMail(url);
 assert.match(html,/Here.{1,2}s your sign-in link/);
 assert.match(html,/>Sign in to Startfund</);
 assert.match(html,new RegExp(`href="${url.replace(/[.?]/g,"\\$&")}"`));
 assert.match(html,/10 minutes/);
 assert.match(html,/It works once/);
 assert.match(html,/you can ignore this email/);
 assert.ok(html.includes(url),"the plain link appears for copying");
 assert.match(text,/Sign in to Startfund: https:\/\/startfund\.test/);
 assert.match(text,/It works once/);
});
