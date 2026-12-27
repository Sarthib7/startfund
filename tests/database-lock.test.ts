import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import test from "node:test";
import {db} from "../lib/database";

test("opening a database that another process is writing to waits instead of failing",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"startfund-lock-")),path=join(dir,"shared.sqlite");
 process.env.RADAR_DB_PATH=path;
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const writer=spawn(process.execPath,["-e",`const {DatabaseSync}=require("node:sqlite");
  const db=new DatabaseSync(process.argv[1]);db.exec("CREATE TABLE t(x);BEGIN IMMEDIATE;INSERT INTO t VALUES (1)");
  console.log("locked");setTimeout(()=>{db.exec("COMMIT");db.close();},400);`,path],{stdio:["ignore","pipe","inherit"]});
 const closed=once(writer,"close");
 await once(writer.stdout,"data");
 assert.deepEqual(await (await db()).all("SELECT x FROM t"),[Object.assign(Object.create(null),{x:1})]);
 await closed;
});
