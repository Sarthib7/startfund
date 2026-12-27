import Link from "next/link";
import {billingConfig} from "../../../../lib/billing-state";
import {BillingControls} from "../../../pricing/billing-controls";

export const metadata={title:"Confirm subscription — Startfund"};
export const dynamic="force-dynamic";

export default function BillingSuccess(){
 return <>
  <div className="ws-head"><div><h1>Confirm your subscription</h1></div></div>
  <section className="panel">{billingConfig()?<BillingControls success/>:<p className="meta">Paid plans aren’t available yet.</p>}</section>
  <p className="ws-note"><Link href="/pricing">Back to plans</Link></p>
 </>;
}
