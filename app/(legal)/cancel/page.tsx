import type { Metadata } from "next";
import { LegalPage } from "../../legal-page";
import { CancelForm } from "./cancel-form";

export const metadata:Metadata={
 title:"Cancel contracts here — Startfund",
 description:"Verträge hier kündigen / Cancel your Startfund subscription.",
};

export default function CancelPage(){
 return <LegalPage
  title="Verträge hier kündigen / Cancel contracts here"
  summary="Cancel your StartFund subscription under § 312k BGB. You keep access until the end of the paid period once cancellation is processed."
 >
  <CancelForm/>
 </LegalPage>;
}
