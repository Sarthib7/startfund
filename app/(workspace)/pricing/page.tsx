import type {Metadata} from "next";
import Link from "next/link";
import {headers} from "next/headers";
import {radarProfileId} from "../../../lib/accounts";
import {billingConfig} from "../../../lib/billing-state";
import {planBenefits,planLimits,planNames} from "../../../lib/plan-benefits";
import {planCards} from "../../../lib/plan-cards";
import {freeVisibleOpportunities} from "../../../lib/plans";
import {saved} from "../../../lib/store";
import {BillingControls} from "../../pricing/billing-controls";
import {PlanCards} from "../../pricing/plan-cards";
import {currentIdentity} from "../identity";

export const metadata={
 title:"Plans — Startfund",
 description:"Compare Free, Pro and Premium plans for Startfund. Start free, then upgrade to see every funding match with alerts and AI analysis.",
} satisfies Metadata;
export const dynamic="force-dynamic";

const icons={
 list:<path d="M4 6h16M4 12h16M4 18h16"/>,
 star:<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>,
 pen:<><path d="M4 20l1-4.5L16.5 4 20 7.5 8.5 19z"/><path d="m14 6.5 3.5 3.5"/></>,
 code:<path d="m8 7-5 5 5 5M16 7l5 5-5 5"/>,
 mail:<><rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7.5 8 6 8-6"/></>,
 bell:<><path d="M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7Z"/><path d="M10 20.5h4"/></>,
};

export default async function Pricing(){
 const [identity,requestHeaders]=await Promise.all([currentIdentity(),headers()]);
 const current=identity?.plan??"Free",cards=planCards(),benefits=planBenefits(),free=freeVisibleOpportunities();
 const id=await radarProfileId(requestHeaders,identity?.accountId);
 const found=current==="Free"&&id?(await saved(id))?.digest?.matches.length??0:0;
 return <>
  <div className="ws-head"><div><h1>{current!=="Free"?`You’re on ${current}`:found>free?`See all ${found} of your matches`:"Plans"}</h1>
   <p className="ws-lead">{current!=="Free"?"You can switch or cancel any time on Stripe’s billing page.":found>free?`Your last search found ${found}. The Free plan shows the top ${free}, and a paid plan opens the other ${found-free}.`:"Start free. Upgrade when you want to see every match."}</p></div></div>
  {billingConfig()?<BillingControls cards={cards} current={current}/>:<><PlanCards cards={cards} current={current}/><p className="ws-note">Paid plans aren’t available yet. Everything in Free works today.</p></>}
  <p className="ws-billing-consent">Paid plans are billed monthly in advance through Stripe and renew monthly until canceled. Before payment you must confirm the EU withdrawal acknowledgement and press &quot;Subscribe and pay&quot;. By subscribing, you agree to our <Link href="/terms">Terms of Service</Link> and <Link href="/refund-policy">Refund Policy</Link>. You can cancel anytime via <Link href="/cancel">Verträge hier kündigen</Link>, and you can withdraw from your contract at any time via <strong><Link href="/withdraw">Vertrag widerrufen / Withdraw from contract</Link></strong>.</p>
  <section className="ws-compare" aria-label="Compare the plans">
   <div className="ws-gains">{(["Pro","Premium"] as const).map(plan=><div key={plan}><h2>{plan==="Pro"?"What Pro gives you":"What Premium adds"}</h2>
    <ul>{benefits[plan].map(({icon,title,text})=><li key={title}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[icon]}</svg>
     <h3>{title}</h3><p>{text}</p></li>)}</ul></div>)}</div>
   <table><caption>Limits on each plan</caption><thead><tr><td/>{planNames.map(name=><th scope="col" key={name}>{name}</th>)}</tr></thead>
    <tbody>{planLimits().map(({label,values})=><tr key={label}><th scope="row">{label}</th>{values.map((value,i)=><td key={planNames[i]}>{value}</td>)}</tr>)}</tbody>
   </table></section>
  <section className="ws-answers" aria-label="Good to know">
   <div><h3>Does paying improve my fit?</h3><p>No. Fit is worked out the same way on every plan. Paying shows you more of the list.</p></div>
   <div><h3>How do I pay or cancel?</h3><p>Payment happens on Stripe after you press Subscribe and pay. After you subscribe, Manage billing on this page and in <Link href="/app/profile">your profile</Link> lets you change your card. You can also cancel at <Link href="/cancel">Verträge hier kündigen</Link>, or withdraw from your contract via <strong><Link href="/withdraw">Vertrag widerrufen / Withdraw from contract</Link></strong>.</p></div>
   <div><h3>What is an AI analysis?</h3><p>A short written summary of your matches that says which to look at first. You’ll find it in your <Link href="/app?view=report">report</Link>.</p></div>
  </section>
 </>;
}
