import type { Metadata } from "next";
import { LegalPage } from "../../../legal-page";
import { peekCancelUndoToken } from "../../../../lib/billing-consumer-requests";
import { KeepSubscriptionForm } from "./keep-form";

export const metadata:Metadata={
 title:"Keep your subscription — Startfund",
 description:"Undo a scheduled StartFund subscription cancellation.",
};
export const dynamic="force-dynamic";

export default async function KeepSubscriptionPage({
 searchParams,
}:{searchParams:Promise<{token?:string}>}){
 const params=await searchParams;
 const token=typeof params.token==="string"?params.token:"";
 const peeked=token?await peekCancelUndoToken(token):null;
 if(!peeked){
  return <LegalPage title="Link expired" summary="This keep-subscription link is invalid or has expired.">
   <p>If you still need help with your subscription, email <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>.</p>
  </LegalPage>;
 }
 return <LegalPage
  title="Keep your subscription"
  summary="Confirm to undo the scheduled cancellation. This page alone does not change your subscription."
 >
  <KeepSubscriptionForm token={token}/>
 </LegalPage>;
}
