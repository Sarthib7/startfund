import Link from "next/link";
import { BrandMark } from "../brand-mark";
import {billingConfig} from "../../lib/billing-state";
import {analysisLimit,freeVisibleOpportunities,paidPrices,plans} from "../../lib/plans";
import {BillingControls} from "./billing-controls";

export const metadata={title:"Pricing — Startfund"};
export const dynamic="force-dynamic";

export default function Pricing(){
 return <div className="shell">
  <header><Link href="/" className="brand"><BrandMark/> Startfund</Link><span className="topline">PRICING</span><Link href="/catalog" className="secondary nav-link pricing-link">Funding catalog ↗</Link></header>
  <main>
   <div className="hero"><p className="eyebrow"><span className="live"/> STARTUP INTELLIGENCE</p><h1>Startfund plans<span>.</span></h1><p>Browse funding for free or get Haiku analysis and higher limits with a paid plan.</p></div>
   <div className="plan-grid pricing-tiers">
    <section className="panel detail plan-card"><div className="section-kicker">01 / FREE</div><h2>Free</h2><p className="plan-price">$0 <small>/ month</small></p><ul>
     <li>Preview up to {freeVisibleOpportunities()} listings per Explore search or scan</li><li>{plans.Free.scan} scans per day</li><li>{plans.Free.draft} template drafts per day</li><li>{analysisLimit("Free")} lifetime Haiku {analysisLimit("Free")===1?"trial":"trials"}, plus any invite credits</li>
    </ul><Link href="/app" className="secondary nav-link pricing-link">Open funding radar ↗</Link></section>
    <section className="panel detail plan-card plan-pro"><div className="section-kicker">02 / PRO</div><h2>Pro</h2><p className="plan-price">${paidPrices.Pro} <small>/ month</small></p><ul>
     <li>Full Explore and scan visibility</li><li>{plans.Pro.scan} scans and {plans.Pro.draft} drafts per day</li><li>{analysisLimit("Pro")} Haiku analyses per calendar month</li><li>Haiku outreach drafts when enabled</li><li>Saved profiles and API access</li>
    </ul></section>
    <section className="panel detail plan-card"><div className="section-kicker">03 / PREMIUM</div><h2>Premium</h2><p className="plan-price">${paidPrices.Premium} <small>/ month</small></p><ul>
     <li>Everything in Pro</li><li>{analysisLimit("Premium")} Haiku analyses per calendar month instead of {analysisLimit("Pro")}</li><li>Weekly newsletter and scheduled funding alerts</li>
    </ul></section>
   </div>
   <section className="panel detail" aria-label="Manage your subscription">{billingConfig()?<BillingControls/>:<p className="badge">Billing coming soon</p>}</section>
  </main>
 </div>;
}
