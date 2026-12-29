import type { Metadata } from "next";
import { headers } from "next/headers";
import { LegalPage } from "../../legal-page";
import { readAccount } from "../../../lib/accounts";
import { billingAccount, billingConfig } from "../../../lib/billing-state";
import { peekCancelToken } from "../../../lib/billing-cancel";
import { CancelForm } from "./cancel-form";

export const metadata:Metadata={
 title:"Cancel contracts here — Startfund",
 description:"Verträge hier kündigen / Cancel your Startfund subscription.",
};
export const dynamic="force-dynamic";

export default async function CancelPage({
 searchParams,
}:{searchParams:Promise<{token?:string;done?:string}>}){
 const params=await searchParams;
 const requestHeaders=await headers();
 const user=await readAccount(requestHeaders);
 const config=billingConfig();
 const account=user&&config?await billingAccount(config.mode,user.id):null;
 const token=typeof params.token==="string"?params.token:null;
 const peeked=token?await peekCancelToken(token):null;
 return <LegalPage
  title="Verträge hier kündigen / Cancel contracts here"
  summary="Cancel your StartFund subscription under § 312k BGB. You keep access until the end of the paid period."
 >
  <CancelForm
   signedIn={Boolean(user)}
   hasPaidPlan={Boolean(account&&account.plan!=="Free")||Boolean(peeked)}
   plan={account&&account.plan!=="Free"?account.plan:null}
   token={token}
   done={params.done==="1"}
  />
 </LegalPage>;
}
