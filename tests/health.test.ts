import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";

process.env.RADAR_DB_LOCAL="1";
process.env.RADAR_DB_PATH=":memory:";

test("GET /api/health returns ok when the database answers",async()=>{
 const {GET}=await import("../app/api/health/route");
 const response=await GET();
 assert.equal(response.status,200);
 const body=await response.json() as {ok:boolean;checks:{database:string}};
 assert.equal(body.ok,true);
 assert.equal(body.checks.database,"ok");
 assert.equal("url" in body,false,"must not leak connection details");
});

test("proxy allowlists /api/health as a public path",()=>{
 const proxy=readFileSync(new URL("../proxy.ts",import.meta.url),"utf8");
 assert.match(proxy,/\/api\/health/);
});

test("uptime and backup runbooks document owner monitor steps",()=>{
 const uptime=readFileSync(new URL("../docs/runbooks/uptime-monitors.md",import.meta.url),"utf8");
 const backup=readFileSync(new URL("../docs/runbooks/database-backup-restore.md",import.meta.url),"utf8");
 assert.match(uptime,/\/api\/health/);
 assert.match(uptime,/billing\/webhook/);
 assert.match(backup,/TURSO_DATABASE_URL/);
 assert.match(backup,/point-in-time|PITR/i);
 assert.match(backup,/Stripe reconcile/);
});
