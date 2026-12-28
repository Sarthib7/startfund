import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {existsSync,mkdtempSync,rmSync,statSync} from "node:fs";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import test from "node:test";

const remote="libsql://never-connect.example.invalid";
function run(code:string,overrides:Record<string,string>={},preload=false){
 const env={...process.env};
 for(const key of ["NODE_TEST_CONTEXT","NODE_ENV","TURSO_DATABASE_URL","TURSO_AUTH_TOKEN","RADAR_DB_PATH","RADAR_DB_LOCAL","VERCEL","VERCEL_ENV","VERCEL_REGION"])delete env[key];
 return spawnSync(process.execPath,["--import","tsx",...(preload?["--import","./scripts/test-env.mjs"]:[]),"--input-type=module","--eval",code],{
  env:{...env,...overrides},encoding:"utf8",timeout:10000,
 });
}

test("test preload rejects remote URLs before test modules execute",()=>{
 for(const [env,expected] of [
  [{TURSO_DATABASE_URL:remote},/Tests refuse non-local TURSO_DATABASE_URL/],
  [{RADAR_DB_PATH:"https://never-connect.example.invalid"},/RADAR_DB_PATH must be a local SQLite path/],
 ] as const){
  const result=run('console.log("test module ran")',env,true);
  assert.equal(result.status,1,result.stderr);
  assert.match(result.stderr,expected);
  assert.doesNotMatch(result.stderr,/never-connect/);
  assert.equal(result.stdout,"");
 }
});

test("the international outcome operator requires explicit production opt-in and rejects test mode",()=>{
 const entry='await import("./scripts/funding-outcomes.ts");';
 const env={TURSO_DATABASE_URL:remote,TURSO_AUTH_TOKEN:"test"};
 const implicit=run('process.argv=["node","funding-outcomes.ts"];'+entry,env);
 assert.equal(implicit.status,1,implicit.stderr);
 assert.match(implicit.stderr,/Usage: npx tsx scripts\/funding-outcomes.ts --production/);
 const inTest=run('process.argv=["node","funding-outcomes.ts","--production"];'+entry,{...env,NODE_ENV:"test"});
 assert.equal(inTest.status,1,inTest.stderr);
 assert.match(inTest.stderr,/Tests cannot opt in to a shared database/);
});

test("the database itself refuses remote URLs in test mode without the preload",()=>{
 const result=run(`import {db} from "./lib/database.ts";
  globalThis.fetch=()=>{throw new Error("network was called");};
  await db();`,{NODE_ENV:"test",TURSO_DATABASE_URL:remote,TURSO_AUTH_TOKEN:"test",VERCEL:"1",VERCEL_REGION:"iad1"});
 assert.equal(result.status,1,result.stderr);
 assert.match(result.stderr,/Tests refuse non-local TURSO_DATABASE_URL/);
 assert.doesNotMatch(result.stderr,/network was called|never-connect/);
});

test("the app selects Turso with credentials but no Vercel system variables",()=>{
 const result=run(`import assert from "node:assert/strict";
  import {db} from "./lib/database.ts";
  globalThis.fetch=()=>{throw new Error("mock Turso request");};
  await assert.rejects(db(),/mock Turso request/);`,
 {NODE_ENV:"production",TURSO_DATABASE_URL:remote,TURSO_AUTH_TOKEN:"test",RADAR_DB_PATH:":memory:"});
 assert.equal(result.status,0,result.stderr);
});

test("local smoke can opt out of using inherited Turso credentials",()=>{
 const dir=mkdtempSync(join(tmpdir(),"startfund-db-target-")),file=join(dir,"local.sqlite");
 try{
  const result=run(`import {db} from "./lib/database.ts";
   globalThis.fetch=()=>{throw new Error("network was called");};
   const store=await db();
   if(store.remote)throw new Error("not SQLite");
   await store.run("INSERT INTO sources VALUES (?,?,?)","test",1,"[]");`,
  {TURSO_DATABASE_URL:remote,TURSO_AUTH_TOKEN:"test",RADAR_DB_PATH:file,RADAR_DB_LOCAL:"1",VERCEL:"1"});
  assert.equal(result.status,0,result.stderr);
  assert.ok(statSync(file).size>0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("operator flags explicitly opt in even when runtime selection would differ",()=>{
 const code=`import assert from "node:assert/strict";
  import {configureOperatorDatabase,sharedDatabaseEnabled} from "./lib/database-target.mjs";
  assert.equal(sharedDatabaseEnabled(),true);
  assert.equal(configureOperatorDatabase([]),false);
  assert.equal(sharedDatabaseEnabled(),false);
  process.env.RADAR_DB_LOCAL="1";
  assert.equal(configureOperatorDatabase(["--production"]),true);
  assert.equal(sharedDatabaseEnabled(),true);`;
 const runtime={TURSO_DATABASE_URL:remote,TURSO_AUTH_TOKEN:"test"};
 const deployed=run(code,runtime);
 assert.equal(deployed.status,0,deployed.stderr);
 const rejected=run(`import {configureOperatorDatabase} from "./lib/database-target.mjs";
  configureOperatorDatabase(["--production"]);`,{...runtime,NODE_ENV:"test"});
 assert.equal(rejected.status,1,rejected.stderr);
 assert.match(rejected.stderr,/Tests cannot opt in to a shared database/);
});

test("local SQLite database files stay private to the current user",()=>{
 const dir=mkdtempSync(join(tmpdir(),"startfund-db-target-")),file=join(dir,"data","local.sqlite");
 try{
  const result=run(`import {db} from "./lib/database.ts";
   globalThis.fetch=()=>{throw new Error("network was called");};
   const store=await db();
   if(store.remote)throw new Error("not SQLite");
   await store.run("INSERT INTO sources VALUES (?,?,?)","test",1,"[]");`,
  {RADAR_DB_PATH:file});
  assert.equal(result.status,0,result.stderr);
  assert.equal(statSync(dirname(file)).mode&0o777,0o700);
  assert.equal(statSync(file).mode&0o777,0o600);
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test("production requires durable storage unless local SQLite is explicitly requested",()=>{
 const dir=mkdtempSync(join(tmpdir(),"startfund-db-target-")),file=join(dir,"local.sqlite");
 try{
  const missing=run(`import {db} from "./lib/database.ts";
   globalThis.fetch=()=>{throw new Error("network was called");};
   await db();`,{NODE_ENV:"production",RADAR_DB_PATH:file});
  assert.equal(missing.status,1,missing.stderr);
  assert.match(missing.stderr,/Set TURSO_DATABASE_URL/);
  assert.doesNotMatch(missing.stderr,/network was called/);
  assert.equal(existsSync(file),false);
  const local=run(`import {db} from "./lib/database.ts";
   globalThis.fetch=()=>{throw new Error("network was called");};
   const store=await db();
   if(store.remote)throw new Error("not SQLite");
   await store.run("INSERT INTO sources VALUES (?,?,?)","test",1,"[]");`,
  {NODE_ENV:"production",RADAR_DB_PATH:file,RADAR_DB_LOCAL:"1"});
  assert.equal(local.status,0,local.stderr);
  assert.ok(statSync(file).size>0);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
