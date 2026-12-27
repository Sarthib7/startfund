import type { PlanCard } from "../app/pricing/plan-cards";
import { analysisLimit,freeVisibleOpportunities,paidPrices,plans,productCount } from "./plans";

// The landing page and the plans page show the same limits, read from the plans themselves.
export const planCards=():PlanCard[]=>[
 {plan:"Free",price:0,summary:"See what’s out there for your idea.",features:[
  productCount("Free"),`Your top ${freeVisibleOpportunities()} matches, with the reasons`,`${plans.Free.scan} searches and ${plans.Free.draft} draft emails a day`,"Insights, report and share links"]},
 {plan:"Pro",price:paidPrices.Pro,summary:"See every match and apply to more of them.",features:[
  productCount("Pro"),"Every match and every listing",`${plans.Pro.scan} searches and ${plans.Pro.draft} draft emails a day`,`${analysisLimit("Pro")} AI analyses a month`]},
 {plan:"Premium",price:paidPrices.Premium,summary:"Have new funding sent to you.",features:[
  "Everything in Pro",productCount("Premium"),"Weekly email and funding alerts",`${analysisLimit("Premium")} AI analyses a month`]},
];
