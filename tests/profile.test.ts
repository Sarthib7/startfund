import assert from "node:assert/strict";
import test from "node:test";
import {keyGroup} from "../app/profile/api-keys";
import {agencyKeyInput} from "../lib/agency-keys";
import {dayMs,meterUsage,usageToday} from "../lib/usage";

process.env.RADAR_DB_PATH=":memory:";
const now=Date.UTC(2026,11,27,11), person={actor:"account:one",ip:"hash-1",plan:"Pro"} as const;

test("usage today adds up every entry point, for this person and this day only",async()=>{
 assert.deepEqual(await usageToday(person.actor,now),{});
 await meterUsage(person,"scan","scan",now);
 await meterUsage(person,"scan","mcp:scan",now);
 await meterUsage(person,"draft","draft",now);
 await meterUsage({...person,actor:"account:two"},"scan","scan",now);
 await meterUsage(person,"scan","scan",now-dayMs);
 assert.deepEqual(await usageToday(person.actor,now),{draft:1,scan:2});
});

test("any key name turns into a group the API accepts",()=>{
 for(const [name,group] of [["My website","my-website"],["  Zürich / CRM ","zurich-crm"],["日本語","personal"],["--","personal"],["a".repeat(63)+" b","a".repeat(63)]]){
  assert.equal(keyGroup(name),group);
  assert.equal(agencyKeyInput.safeParse({agency:keyGroup(name),name:name.trim(),scopes:["funding:read"]}).success,true);
 }
});
