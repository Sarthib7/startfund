import assert from "node:assert/strict";
import test from "node:test";
import { emailTemplate } from "../lib/email-template";

test("escapes every inserted value",()=>{
 const {html,text}=emailTemplate({
  origin:"https://startfund.test",
  preheader:"<script>alert(1)</script>",
  title:"Hi <b>there</b> & welcome",
  paragraphs:["Quote \" and amp &","<img onerror=alert(1)>"],
  button:{label:"<click>",url:"https://startfund.test/go"},
  code:"<code>",
  note:"& note",
  footer:`<a href="https://startfund.test/u">Unsubscribe</a>`,
 });
 assert.doesNotMatch(html, /<\s*script\b/i);
 assert.doesNotMatch(html,/<img onerror/);
 assert.match(html,/&lt;img onerror=alert\(1\)&gt;/);
 assert.match(html,/Hi &lt;b&gt;there&lt;\/b&gt; &amp; welcome/);
 assert.match(html,/Quote &quot; and amp &amp;/);
 assert.match(html,/&lt;click&gt;/);
 assert.match(html,/&lt;code&gt;/);
 assert.match(html,/&amp; note/);
 // footer is raw, trusted HTML: the anchor survives
 assert.match(html,/<a href="https:\/\/startfund\.test\/u">Unsubscribe<\/a>/);
 assert.ok(text.includes("Hi <b>there</b> & welcome"));
 assert.ok(!text.includes("<script>"));
});

test("plain text keeps an escaped entity escaped instead of decoding it",()=>{
 const {text}=emailTemplate({
  preheader:"p",
  title:"Entities",
  bodyHtml:"<p>&amp;lt; literal</p>",
 });
 assert.ok(text.includes("&lt; literal"),"&amp;lt; stays &lt; in plain text");
 assert.ok(!text.includes("< literal"),"&amp;lt; must never decode down to <");
});

test("only allows https links, except on localhost",()=>{
 assert.throws(()=>emailTemplate({preheader:"p",title:"t",button:{label:"Go",url:"http://example.com"}}));
 assert.doesNotThrow(()=>emailTemplate({preheader:"p",title:"t",button:{label:"Go",url:"http://localhost:3100/x"}}));
 assert.doesNotThrow(()=>emailTemplate({preheader:"p",title:"t",button:{label:"Go",url:"https://example.com"}}));
 assert.throws(()=>emailTemplate({origin:"http://example.com",preheader:"p",title:"t"}));
 assert.doesNotThrow(()=>emailTemplate({origin:"http://localhost:3100",preheader:"p",title:"t"}));
});

test("shows the Startfund name as text, with or without a logo image",()=>{
 const withLogo=emailTemplate({origin:"https://startfund.test",preheader:"p",title:"t"});
 assert.match(withLogo.html,/alt="Startfund"/);
 assert.match(withLogo.html,/startfund-email-logo\.png/);
 const withoutLogo=emailTemplate({preheader:"p",title:"t"});
 assert.doesNotMatch(withoutLogo.html,/<img/);
 assert.match(withoutLogo.html,/>Startfund</);
});

test("supports dark mode through color-scheme and a prefers-color-scheme block",()=>{
 const {html}=emailTemplate({preheader:"p",title:"t"});
 assert.match(html,/name="color-scheme" content="light dark"/);
 assert.match(html,/prefers-color-scheme:dark/);
});

test("always returns a plain text version",()=>{
 const {text}=emailTemplate({preheader:"p",title:"Sign in",paragraphs:["One line.","Another line."],note:"A note.",footer:"bye"});
 assert.match(text,/Sign in/);
 assert.match(text,/One line\./);
 assert.match(text,/A note\./);
 assert.match(text,/Startfund · bye/);
});
