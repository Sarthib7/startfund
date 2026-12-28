import type { Metadata } from "next";
import { LegalContact, LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Refund Policy — Startfund",
 description:"Cancellation and refund terms for Startfund paid subscriptions from Ironvale Technologies LLC.",
};

export default function RefundPolicy(){
 return <LegalPage title="Refund Policy" summary="How cancellation, refunds, and billing questions work for Startfund paid subscriptions.">
  <section>
   <h2>1. Scope and Payment Details</h2>
   <p>This Refund Policy applies to paid Startfund subscriptions sold by Ironvale Technologies LLC, 30 N Gould Street, Sheridan, WY 82801, USA. Startfund’s public and payment name is Ironvale LLC, and charges may appear on your bank or card statement as “IRONVALE LLC.” Payments are processed by Stripe. Startfund does not store full card numbers.</p>
  </section>
  <section>
   <h2>2. Canceling Your Subscription</h2>
   <p>You can cancel your subscription at any time through Manage billing in Startfund or the Stripe Customer Portal. Cancellation stops future renewals, and you keep access to your paid plan through the end of the paid period.</p>
  </section>
  <section>
   <h2>3. No Refunds for Unused Time</h2>
   <p>Except as described below, payments are non-refundable. We do not provide refunds or credits for unused time or partial billing periods, and we do not prorate subscriptions that are canceled during a billing period.</p>
  </section>
  <section>
   <h2>4. Discretionary Exceptions</h2>
   <p>At Ironvale Technologies LLC’s sole discretion, we may consider an exception for an accidental or mistaken subscription, or for a duplicate or unauthorized charge, if you contact us within 15 days of the charge at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>. Please include the email address on your Startfund account, the charge date, and the amount. We may ask for additional information to verify the request. Sending a request does not guarantee that a refund will be approved.</p>
   <p>If you believe a charge is unauthorized, contact us as soon as possible and also contact your bank or card issuer.</p>
  </section>
  <section>
   <h2>5. Approved Refunds</h2>
   <p>If a refund is approved, we will return the amount to the original payment method. Approved refunds typically take 5–10 business days to appear, depending on your bank or card issuer. We cannot control how quickly your bank or card issuer posts the refund after it is issued.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
