import { analysisLimit,freeVisibleOpportunities,plans,productLimits,type PaidPlan,type Plan } from "./plans";

export const planNames=Object.keys(plans) as Plan[];
type Benefit={icon:"list"|"star"|"pen"|"code"|"mail"|"bell";title:string;text:string};

// What someone can do with a plan. The plan cards and the limits below hold the numbers.
export const planBenefits=():Record<PaidPlan,Benefit[]>=>({
 Pro:[
  {icon:"list",title:"See everything that fits you",text:`Open every match, not only your top ${freeVisibleOpportunities()}, and see when one changes.`},
  {icon:"star",title:"Know where to start",text:"AI analysis picks up to three matches to look at first and says why."},
  {icon:"pen",title:"Let AI write the first email",text:"It drafts from your profile when AI is available. Free uses a template."},
  {icon:"code",title:"Search from your own tools",text:"Use API keys in your own code."},
 ],
 Premium:[
  {icon:"mail",title:"Get new funding by email",text:"One email a week with what’s new for your topics and regions."},
  {icon:"bell",title:"Hear about it sooner",text:"Choose daily alerts for new funding and changed deadlines."},
  {icon:"star",title:"Ask for advice more often",text:`Run ${analysisLimit("Premium")} AI analyses a month instead of ${analysisLimit("Pro")}.`},
  {icon:"list",title:"Keep more products",text:`Look for funding for ${productLimits.Premium} products instead of ${productLimits.Pro}.`},
 ],
});

// One row per limit, with a value for each plan in the order of planNames.
export const planLimits=():{label:string;values:(string|number)[]}[]=>[
 {label:"Products",values:planNames.map(plan=>productLimits[plan])},
 {label:"Matches you see",values:[freeVisibleOpportunities(),"All","All"]},
 {label:"Listings in a search",values:[freeVisibleOpportunities(),"All","All"]},
 {label:"Searches a day",values:planNames.map(plan=>plans[plan].scan)},
 {label:"Draft emails a day",values:planNames.map(plan=>plans[plan].draft)},
 {label:"Share links a day",values:planNames.map(plan=>plans[plan].share)},
 {label:"AI analyses a month",values:planNames.map(plan=>plan==="Free"?`${analysisLimit(plan)} to try`:analysisLimit(plan))},
];
