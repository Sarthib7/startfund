import type { Metadata } from "next";
import { LegalPage } from "../../legal-page";
import { WithdrawForm } from "./withdraw-form";

export const metadata:Metadata={
 title:"Withdraw from contract — Startfund",
 description:"Vertrag widerrufen / Withdraw from your Startfund contract (BGB § 356a).",
};

export default function WithdrawPage(){
 return <LegalPage
  title="Vertrag widerrufen / Withdraw from contract"
  summary="Exercise your statutory right of withdrawal. Separate from subscription cancellation."
 >
  <WithdrawForm/>
 </LegalPage>;
}
