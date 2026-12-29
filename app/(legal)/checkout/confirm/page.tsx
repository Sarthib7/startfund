import type { Metadata } from "next";
import { LegalPage } from "../../../legal-page";
import { verifyCheckoutConsentToken } from "../../../../lib/billing-consumer-requests";
import { CheckoutConfirmForm } from "./confirm-form";

export const metadata:Metadata={
 title:"Confirm checkout — Startfund",
 description:"Confirm the EU withdrawal acknowledgement before paying for Startfund.",
};
export const dynamic="force-dynamic";

export default async function CheckoutConfirmPage({
 searchParams,
}:{searchParams:Promise<{token?:string}>}){
 const params=await searchParams;
 const token=typeof params.token==="string"?params.token:"";
 const claimed=token?verifyCheckoutConsentToken(token):null;
 if(!claimed){
  return <LegalPage title="Checkout link expired" summary="This checkout confirmation link is invalid or has expired.">
   <p>Request a new checkout link from your agent or start again from <a href="/pricing">Pricing</a>.</p>
  </LegalPage>;
 }
 return <LegalPage
  title="Confirm checkout"
  summary={`Confirm your ${claimed.plan} subscription before Stripe opens.`}
 >
  <CheckoutConfirmForm token={token} plan={claimed.plan}/>
 </LegalPage>;
}
