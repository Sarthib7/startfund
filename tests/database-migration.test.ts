import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {DatabaseSync} from "node:sqlite";

const directory=mkdtempSync(join(tmpdir(),"startfund-migration-"));
const databasePath=join(directory,"legacy.sqlite");
process.env.RADAR_DB_PATH=databasePath;

test("existing billing tables gain new columns before schema triggers run",async t=>{
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const legacy=new DatabaseSync(databasePath);
 legacy.exec(`CREATE TABLE billing_customers_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),customer TEXT NOT NULL,
  account_id TEXT,legacy_visitor TEXT,key_hash TEXT,PRIMARY KEY(stripe_mode,customer)
 )`);
 legacy.exec(`CREATE TABLE billing_subscriptions_v2 (
  stripe_mode TEXT NOT NULL CHECK(stripe_mode IN ('test','live')),id TEXT NOT NULL,customer TEXT NOT NULL,
  status TEXT NOT NULL,tier TEXT NOT NULL CHECK(tier IN ('Pro','Premium')),event_created INTEGER NOT NULL,
  PRIMARY KEY(stripe_mode,id)
 )`);
 legacy.close();

 const {db}=await import("../lib/database");
 const store=await db();
 const subColumns=(await store.all("SELECT name FROM pragma_table_info('billing_subscriptions_v2')")).map(row=>String(row.name));
 const customerColumns=(await store.all("SELECT name FROM pragma_table_info('billing_customers_v2')")).map(row=>String(row.name));
 assert.ok(subColumns.includes("past_due_since"),"legacy subscriptions table gains past_due_since");
 assert.ok(customerColumns.includes("dispute_open"),"legacy customers table gains dispute_open");

 const now=Date.UTC(2026,11,29);
 await store.run("INSERT INTO billing_customers_v2(stripe_mode,customer,legacy_visitor) VALUES('test','cus_migration','legacy-1')");
 await store.run(
  "INSERT INTO billing_events_v2(stripe_mode,id,created,customer,subscription,status,tier) VALUES('test','evt_1',?,'cus_migration','sub_1','past_due','Pro')",
  now,
 );
 const rows=await store.all("SELECT past_due_since FROM billing_subscriptions_v2 WHERE stripe_mode='test' AND id='sub_1'");
 assert.equal(Number(rows[0]?.past_due_since),now,"the rebuilt trigger records past_due_since");
});
