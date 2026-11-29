import assert from "node:assert/strict";
import test from "node:test";
import {fundingModel} from "../agent/agent";

test("Eve requires an Anthropic key and selects direct Claude Haiku",t=>{
 const previous=process.env.ANTHROPIC_API_KEY;
 t.after(()=>{
  if(previous===undefined)delete process.env.ANTHROPIC_API_KEY;
  else process.env.ANTHROPIC_API_KEY=previous;
 });
 delete process.env.ANTHROPIC_API_KEY;
 assert.throws(fundingModel,/Set ANTHROPIC_API_KEY/);
 process.env.ANTHROPIC_API_KEY="test-only-anthropic-key";
 const {model}=fundingModel();
 assert.equal(model.provider,"anthropic.messages");
 assert.equal(model.modelId,"claude-haiku-5-5");
});
