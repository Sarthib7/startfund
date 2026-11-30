import assert from "node:assert/strict";
import test from "node:test";
import { GET as refreshRoute } from "../app/api/cron/refresh-catalog/route";

test("catalog refresh route rejects missing and wrong cron credentials",async()=>{
 delete process.env.CRON_SECRET;
 const missingSecret=await refreshRoute(new Request("https://startfund.test/api/cron/refresh-catalog"));
 assert.equal(missingSecret.status,401);
 process.env.CRON_SECRET="test-only-cron-secret";
 const wrongSecret=await refreshRoute(new Request("https://startfund.test/api/cron/refresh-catalog",{
  headers:{authorization:"Bearer wrong-secret"},
 }));
 assert.equal(wrongSecret.status,401);
 delete process.env.CRON_SECRET;
});

test("vercel cron config targets the protected catalog refresh route",async()=>{
 const {readFile}=await import("node:fs/promises");
 const config=JSON.parse(await readFile("vercel.json","utf8"));
 assert.ok(config.crons.some((cron:{path:string;schedule:string})=>cron.path==="/api/cron/refresh-catalog"&&cron.schedule==="0 6 * * *"));
 assert.ok(config.crons.some((cron:{path:string;schedule:string})=>cron.path==="/api/cron/premium-delivery"));
});
