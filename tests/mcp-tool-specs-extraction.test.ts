import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

test("the committed Rust tool specifications match the Node source",()=>{
 const output=execFileSync(process.execPath,["scripts/extract-tool-specs.mjs","--check"],{encoding:"utf8"});
 assert.match(output,/tool specs current: 12 public and 3 admin/);
});
