import type { ReactNode } from "react";
import type { Plan } from "../../lib/plans";

export type PlanCard={plan:Plan;price:number;summary:string;features:string[]};

// The recommended plan is the filled one. `action` is the button or note for each plan.
export function PlanCards({cards,current,action}:{cards:readonly PlanCard[];current?:Plan;action?:(plan:Plan)=>ReactNode}){
 return <div className="plans">{cards.map(({plan,price,summary,features})=><section key={plan} aria-label={plan} data-lead={plan==="Pro"||undefined}>
  <h2>{plan}{plan===current&&<span>Your plan</span>}</h2>
  <p className="plans-price">${price}<small>{price?"per month":"no card needed"}</small></p>
  <p className="plans-summary">{summary}</p>
  <div className="plans-action">{action?.(plan)}</div>
  <ul>{features.map(feature=><li key={feature}>{feature}</li>)}</ul>
 </section>)}</div>;
}
