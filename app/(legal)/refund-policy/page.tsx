import type { Metadata } from "next";
import Link from "next/link";
import { LegalContact, LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Refund Policy — Startfund",
 description:"Cancellation, withdrawal, and refund terms for Startfund paid subscriptions from Ironvale Technologies LLC.",
};

export default function RefundPolicy(){
 return <LegalPage title="Refund Policy" summary="How cancellation, withdrawal, refunds, and billing questions work for Startfund paid subscriptions.">
  <section>
   <h2>1. Scope and Payment Details</h2>
   <p>This Refund Policy applies to paid Startfund subscriptions sold by Ironvale Technologies LLC, 30 N Gould Street, Sheridan, WY 82801, USA. Charges may appear on your bank or card statement as “IRONVALE LLC.” Payments are processed by Stripe. Startfund does not store full card numbers.</p>
  </section>
  <section>
   <h2>2. Canceling Your Subscription</h2>
   <p>You can cancel your subscription at any time through Manage billing in Startfund, the Stripe Customer Portal, or the <Link href="/cancel">“Cancel contracts here” / “Verträge hier kündigen”</Link> button. Cancellation stops future renewals, and you keep access to your paid plan through the end of the paid period.</p>
  </section>
  <section>
   <h2>3. Right of withdrawal for consumers (EU/EEA and UK)</h2>
   <p>If you are a consumer, meaning you use StartFund for purposes outside your trade, business or profession, and you live in the EU/EEA or the UK, you have the right to withdraw from a paid StartFund subscription within 14 days without giving any reason.</p>
   <h3>Withdrawal instructions</h3>
   <p><em>Right of withdrawal</em></p>
   <p>You have the right to withdraw from this contract within 14 days without giving any reason.</p>
   <p>The withdrawal period expires 14 days after the day the contract was concluded.</p>
   <p>To exercise the right of withdrawal, you must inform us, Ironvale Technologies LLC, 30 N Gould St, Ste R, Sheridan, WY 82801, USA, email: hello@ironvale.llc, of your decision to withdraw from this contract by an unequivocal statement (for example a letter sent by post or an email). You may use the attached model withdrawal form, but it is not obligatory. You can also withdraw online using the &quot;Withdraw from contract&quot; / &quot;Vertrag widerrufen&quot; function at <Link href="/withdraw">https://startfund.ironvale.llc/withdraw</Link>.</p>
   <p>To meet the withdrawal deadline, it is sufficient for you to send your communication concerning your exercise of the right of withdrawal before the withdrawal period has expired.</p>
   <p><em>Effects of withdrawal</em></p>
   <p>If you withdraw from this contract, we shall reimburse all payments received from you, without undue delay and in any event not later than 14 days from the day on which we are informed about your decision to withdraw from this contract. We will carry out such reimbursement using the same means of payment as you used for the initial transaction, unless expressly agreed otherwise with you; in any event, you will not incur any fees as a result of such reimbursement.</p>
   <p>If you requested that the service begin during the withdrawal period, you shall pay us a reasonable amount corresponding to the proportion of the service already provided up to the time you informed us that you were exercising the right of withdrawal, in comparison with the full coverage of the contract.</p>
   <p><em>Early expiry of the right of withdrawal</em></p>
   <p>Your right of withdrawal expires before the end of the 14 days if we have fully provided the service, and only if you expressly requested that we begin before the end of the withdrawal period and acknowledged that you lose your right of withdrawal once the contract has been fully performed, and we sent you confirmation of this on a durable medium (for example email).</p>
   <h3>Model withdrawal form</h3>
   <p>(complete and return this form only if you wish to withdraw from the contract)</p>
   <p>To: Ironvale Technologies LLC, 30 N Gould St, Ste R, Sheridan, WY 82801, USA, email: hello@ironvale.llc</p>
   <p>I/We (*) hereby withdraw from the contract concluded by me/us (*) for the provision of the following service: [StartFund plan, Pro / Premium]</p>
   <p>Ordered on (*) / account email: _______________</p>
   <p>Name of consumer(s): _______________</p>
   <p>Address of consumer(s): _______________</p>
   <p>Signature of consumer(s) (only if this form is notified on paper): _______________</p>
   <p>Date: _______________</p>
   <p>(*) Delete as appropriate.</p>
  </section>
  <section>
   <h2>4. Cancellation and unused time</h2>
   <p>You can cancel your subscription at any time, including through the &quot;Cancel contracts here&quot; / &quot;Verträge hier kündigen&quot; button. Cancellation stops future renewals, and you keep access until the end of the paid period. Apart from your statutory rights, including the right of withdrawal above, we do not refund unused time or partial billing periods.</p>
  </section>
  <section>
   <h2>5. Other refunds</h2>
   <p>If you were charged twice, charged after cancelling, or charged without your authorisation, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> and we will refund the incorrect charge. We may also give refunds in other cases, for example an accidental subscription. These goodwill refunds are in addition to, and never limit, your statutory rights.</p>
  </section>
  {/* B1 §6 USDC omitted: x402 pay-per-report is inert until X402_PAY_TO_* is set (docs/x402.md; live POST returns 404). */}
  <section>
   <h2>6. Statutory rights</h2>
   <p>Nothing in this Refund Policy limits any right you have under mandatory law, including your right of withdrawal and your statutory rights if a digital product or service is defective or not as described. If this policy conflicts with mandatory law, mandatory law applies.</p>
  </section>
  <section>
   <h2>7. Approved Refunds</h2>
   <p>If a refund is approved, we will return the amount to the original payment method. Approved refunds typically take 5–10 business days to appear, depending on your bank or card issuer. We cannot control how quickly your bank or card issuer posts the refund after it is issued.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
