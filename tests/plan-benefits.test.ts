import assert from "node:assert/strict";
import test from "node:test";
import {planBenefits,planLimits,planNames} from "../lib/plan-benefits";
import {plans,productLimits} from "../lib/plans";

const text=()=>JSON.stringify(planBenefits());

test("the limits table has one value per plan and follows the plans",()=>{
 const rows=planLimits(),row=(label:string)=>rows.find(limit=>limit.label===label)?.values;
 assert.deepEqual(planNames,["Free","Pro","Premium"]);
 for(const {label,values} of rows)assert.equal(values.length,planNames.length,label);
 assert.deepEqual(row("Products"),planNames.map(plan=>productLimits[plan]));
 assert.deepEqual(row("Searches a day"),planNames.map(plan=>plans[plan].scan));
 assert.deepEqual(row("Draft emails a day"),planNames.map(plan=>plans[plan].draft));
 assert.deepEqual(row("Share links a day"),planNames.map(plan=>plans[plan].share));
});

test("limits and benefits follow the configured numbers",t=>{
 const set={FREE_VISIBLE_OPPORTUNITIES:"7",FREE_ANALYSIS_TRIAL:"2",PRO_MONTHLY_ANALYSES:"12",PREMIUM_MONTHLY_ANALYSES:"44"};
 const before=Object.fromEntries(Object.keys(set).map(name=>[name,process.env[name]]));
 t.after(()=>{for(const [name,value] of Object.entries(before))if(value===undefined)delete process.env[name];else process.env[name]=value;});
 Object.assign(process.env,set);
 const rows=planLimits();
 assert.deepEqual(rows[1].values,[7,"All","All"]);
 assert.deepEqual(rows.at(-1)?.values,["2 to try",12,44]);
 assert.match(text(),/your top 7/);
 assert.match(text(),/44 AI analyses a month instead of 12/);
});
