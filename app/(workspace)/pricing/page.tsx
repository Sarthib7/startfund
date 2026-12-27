import Link from "next/link";
import {headers} from "next/headers";
import {radarProfileId} from "../../../lib/accounts";
import {billingConfig} from "../../../lib/billing-state";
import {planCards} from "../../../lib/plan-cards";
import {analysisLimit,freeVisibleOpportunities,plans} from "../../../lib/plans";
import {saved} from "../../../lib/store";
import {BillingControls} from "../../pricing/billing-controls";
import {PlanCards} from "../../pricing/plan-cards";
import {SignalMark} from "../../fit";
import {currentIdentity} from "../identity";

export const metadata={title:"Plans — Startfund"};
export const dynamic="force-dynamic";

const names=["Free","Pro","Premium"] as const;
const yes=[false,true,true] as const,top=[false,false,true] as const;

export default async function Pricing(){
 const [identity,requestHeaders]=await Promise.all([currentIdentity(),headers()]);
 const current=identity?.plan??"Free",cards=planCards(),trial=analysisLimit("Free"),free=freeVisibleOpportunities();
 const id=radarProfileId(requestHeaders,identity?.accountId);
 const found=current==="Free"&&id?(await saved(id))?.digest?.matches.length??0:0;
 const groups:{title:string;rows:[string,readonly (string|number|boolean)[]][]}[]=[
  {title:"Find funding",rows:[
   ["Matches you can see",[`Top ${free}`,"All","All"]],
   ["Listings per search in Browse",[`First ${free}`,"All","All"]],
   ["Searches a day",names.map(plan=>plans[plan].scan)],
  ]},
  {title:"Apply",rows:[
   ["Draft emails a day",names.map(plan=>plans[plan].draft)],
   ["Drafts written by AI, when available",yes],
   ["AI analyses",[`${trial} to try`,`${analysisLimit("Pro")} a month`,`${analysisLimit("Premium")} a month`]],
   ["Share links a day",names.map(plan=>plans[plan].share)],
  ]},
  {title:"Stay up to date",rows:[["Weekly email",top],["Funding alerts",top]]},
  {title:"Connect your tools",rows:[["Saved profiles",yes],["API access",yes]]},
 ];
 return <>
  <div className="ws-head"><div><h1>{current!=="Free"?`You’re on ${current}`:found>free?`See all ${found} of your matches`:"Plans"}</h1>
   <p className="ws-lead">{current!=="Free"?"You can switch or cancel any time on Stripe’s billing page.":found>free?`Your last search found ${found}. The Free plan shows the top ${free}, and a paid plan opens the other ${found-free}.`:"Start free. Upgrade when you want to see every match."}</p></div></div>
  {billingConfig()?<BillingControls cards={cards} current={current}/>:<><PlanCards cards={cards} current={current}/><p className="ws-note">Paid plans aren’t available yet. Everything in Free works today.</p></>}
  <section className="ws-compare" aria-labelledby="compare"><h2 id="compare">Compare the plans</h2>
   <table><thead><tr><td/>{names.map(name=><th scope="col" key={name}>{name}</th>)}</tr></thead>
    {groups.map(({title,rows})=><tbody key={title}><tr><th colSpan={4} scope="rowgroup">{title}</th></tr>
     {rows.map(([label,values])=><tr key={label}><th scope="row">{label}</th>{values.map((value,i)=><td key={names[i]}>{value===true?<SignalMark state="yes" label="Included"/>:value===false?<span className="ws-none">Not included</span>:value}</td>)}</tr>)}</tbody>)}
   </table></section>
  <section className="ws-answers" aria-label="Good to know">
   <div><h3>Does paying improve my fit?</h3><p>No. Fit is worked out the same way on every plan. Paying shows you more of the list.</p></div>
   <div><h3>How do I pay or cancel?</h3><p>Payment happens on Stripe. After you subscribe, Manage billing on this page and in <Link href="/app/profile">your profile</Link> lets you change your card or cancel.</p></div>
   <div><h3>What is an AI analysis?</h3><p>A short written summary of your matches that says which to look at first. You’ll find it in your <Link href="/app?view=report">report</Link>.</p></div>
  </section>
 </>;
}
