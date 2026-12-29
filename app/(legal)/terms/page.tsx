import type { Metadata } from "next";
import Link from "next/link";
import { LegalContact, LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Terms of Service — Startfund",
 description:"Terms of Service for Startfund, a funding-discovery service operated by Ironvale Technologies LLC.",
};

export default function TermsOfService(){
 return <LegalPage title="Terms of Service" summary="These Terms govern access to and use of Startfund, including free features and paid subscriptions.">
  <section>
   <h2>1. Acceptance of These Terms</h2>
   <p>Startfund is a funding-discovery service operated by Ironvale Technologies LLC (“Ironvale,” “we,” “us,” or “our”), a Wyoming limited liability company located at 30 N Gould Street, Sheridan, WY 82801, USA.</p>
   <p>By accessing or using Startfund, creating an account, or purchasing a subscription, you agree to these Terms of Service (“Terms”), our <Link href="/privacy">Privacy Policy</Link>, and our <Link href="/refund-policy">Refund Policy</Link>, which are incorporated into these Terms by reference. If you do not agree, do not use Startfund.</p>
   <p>If you use Startfund on behalf of an organization, you represent that you have authority to bind that organization to these Terms.</p>
  </section>
  <section>
   <h2>2. Eligibility and Account Responsibility</h2>
   <p>You must be at least 18 years old (or the age of majority where you live) and able to form a binding contract to use Startfund. You agree to provide accurate account information and to keep it current.</p>
   <p>You are responsible for maintaining the security of your email and account, and for all activity that occurs under your account. Tell us promptly at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> if you believe your account has been compromised or accessed without your authorization.</p>
  </section>
  <section>
   <h2>3. The Startfund Service</h2>
   <p>Startfund helps founders and teams find funding that fits their project. Depending on the features you use, it lets you describe your company or idea, matches it against a catalog of grants, accelerators, investors, startup credits, and other funding programs, and shows deadlines, amounts, eligibility information, notes, and links to third-party sources. Features may include saved matches, alerts, profiles, reports, an agent skill, and an MCP endpoint.</p>
   <p>We may add, change, or remove features and may offer free and paid plans with different limits. We work to keep catalog data useful and current, but listings and program details can change without notice.</p>
  </section>
  <section>
   <h2>4. Plans, Billing, and Renewal</h2>
   <p>We offer the following paid plans unless a different price is shown at checkout: Pro at $9 per month and Premium at $19 per month, plus any applicable taxes. Paid plans are billed monthly in advance through our payment processor, Stripe.</p>
   <p>Subscriptions automatically renew each month at the then-current price until you cancel. By subscribing, you authorize recurring monthly charges to your payment method through Stripe. We may change subscription prices only in line with section 14. A new price applies to you only after the notice period, and for consumers only with your express agreement. You can cancel before a new price applies. Charges may appear on your bank or card statement as “IRONVALE LLC.”</p>
   <p>You can cancel at any time using the Manage billing button in Startfund or the Stripe Customer Portal. You can also cancel through the &quot;Verträge hier kündigen&quot; button in the footer of our website. Cancellation stops future renewals, and you keep access to your paid plan through the end of the paid period. Cancellation does not automatically refund amounts already paid. If you are a consumer, our <Link href="/refund-policy">Refund Policy</Link> also explains your statutory right of withdrawal, and all refunds are governed by it.</p>
   <p>Payments are processed by Stripe. Startfund does not store full card numbers. Your payment details are provided to and handled by Stripe under Stripe’s terms and privacy practices.</p>
  </section>
  <section>
   <h2>5. Acceptable Use</h2>
   <p>You agree not to misuse Startfund. In particular, you may not:</p>
   <ul>
    <li>use Startfund for unlawful, fraudulent, or infringing purposes;</li>
    <li>access or attempt to access another person’s account or data, or interfere with the security or operation of Startfund;</li>
    <li>probe, scan, overload, or bypass authentication, usage limits, rate limits, or other technical protections;</li>
    <li>scrape, copy, resell, or redistribute Startfund or its catalog except as expressly permitted in writing or through features we provide;</li>
    <li>upload malicious code or content that violates the rights or privacy of others;</li>
    <li>send spam, create accounts through automated means, or misrepresent your identity; or</li>
    <li>use Startfund in violation of applicable law or third-party terms.</li>
   </ul>
   <p>We may suspend or limit access to protect Startfund, our users, or third parties, or to address violations of these Terms.</p>
  </section>
  <section>
   <h2>6. Your Content and Profile</h2>
   <p>You are responsible for the information you provide to Startfund, including your account details, company or project profile, website URL, descriptions, saved opportunities, notes, and messages you send through the service (“Your Content”). You represent that you have the rights needed to provide Your Content and that it does not violate these Terms or the rights of others.</p>
   <p>You keep ownership of Your Content. You grant Ironvale a limited, non-exclusive license to host, process, display, and use Your Content only as needed to provide and improve Startfund for you, generate the features you request, and comply with law. Do not include sensitive personal information, trade secrets, or confidential information that you are not authorized to share with us and our service providers.</p>
  </section>
  <section>
   <h2>7. Funding Information Is Not Advice</h2>
   <p>Startfund provides information about funding opportunities. Listings, matches, eligibility notes, amounts, deadlines, application guidance, and AI-generated analyses are for general information only. They are not legal, tax, financial, accounting, or investment advice, and they do not create a professional-client relationship.</p>
   <p>Funding programs are run by third parties and have their own rules. Always confirm eligibility, terms, deadlines, and application requirements on the program’s official page before relying on them. We do not guarantee that any listing is accurate, complete, or current, or that you will win, receive, or qualify for any grant, credit, investment, or other funding outcome.</p>
  </section>
  <section>
   <h2>8. Third-Party Links and Services</h2>
   <p>Startfund includes links to third-party websites, programs, and services, and may use third-party services for sign-in, payments, hosting, and other functions. We do not control third-party websites or services, and their terms and privacy practices apply to your use of them. Inclusion of a program or link is not an endorsement. We are not responsible for third-party content, availability, or actions.</p>
  </section>
  <section>
   <h2>9. Intellectual Property</h2>
   <p>Startfund, including its website, software, design, text, databases, curated catalog, and branding, is owned by Ironvale or its licensors and is protected by intellectual property and other laws. Subject to these Terms, we grant you a limited, non-exclusive, non-transferable, revocable license to access and use Startfund for your internal or personal business purposes.</p>
   <p>You may not copy, modify, distribute, sell, lease, reverse engineer, or create derivative works from Startfund except as permitted by law or with our prior written consent. Third-party names, logos, and program information remain the property of their respective owners and are used for identification and informational purposes.</p>
  </section>
  <section>
   <h2>10. Termination</h2>
   <p>You may stop using Startfund at any time and may cancel a paid subscription as described above. We may suspend or terminate your access or a plan if you violate these Terms, if we are required to do so by law, or if continuing to provide Startfund is no longer commercially or technically practicable. Where reasonable, we will try to give notice. Sections that by their nature should survive termination, including billing obligations, disclaimers, limitation of liability, and governing law, will survive.</p>
  </section>
  <section>
   <h2>11. Disclaimers and statutory rights</h2>
   <p>We provide StartFund with reasonable care and skill. Funding information comes partly from third-party sources and can change; section 7 explains that it is not advice and that we do not guarantee any funding outcome.</p>
   <p>If you are a consumer, your statutory rights for digital products and services remain unaffected.</p>
   <p>If you are a business customer, StartFund is provided &quot;as is&quot; and &quot;as available&quot;, and, to the extent permitted by law, we exclude implied warranties of merchantability, fitness for a particular purpose, title and non-infringement. Section 12 applies to our liability.</p>
  </section>
  <section>
   <h2>12. Limitation of liability</h2>
   <p>12.1 We are liable without limitation for damage caused intentionally or by gross negligence, for injury to life, body or health, under the German Product Liability Act (Produkthaftungsgesetz) where it applies, and to the extent of any guarantee we have expressly given.</p>
   <p>12.2 If we negligently breach an essential contractual duty, meaning a duty whose fulfilment makes the proper performance of the contract possible in the first place and on which you may regularly rely (a cardinal duty), our liability is limited to the damage that is typical for this kind of contract and was foreseeable when the contract was concluded.</p>
   <p>12.3 In all other cases, our liability for ordinary negligence is excluded.</p>
   <p>12.4 Where our liability is limited under 12.2 or 12.3, our total liability is also limited to the greater of (a) the amount you paid us for StartFund in the 12 months before the event giving rise to the claim, or (b) USD 100. For business customers, we are in addition not liable for indirect or consequential loss, lost profits, loss of data that you could have avoided by keeping reasonable backups, or for lost funding opportunities, except as stated in 12.1.</p>
   <p>12.5 The limits in this section also apply to claims against our members, managers, employees, agents and vicarious agents.</p>
   <p>12.6 Nothing in these Terms limits liability that cannot be limited under mandatory law, including mandatory consumer-protection law.</p>
  </section>
  <section>
   <h2>13. Governing law and disputes</h2>
   <p>13.1 These Terms are governed by the laws of the State of Wyoming, USA, without regard to conflict-of-law rules. The United Nations Convention on Contracts for the International Sale of Goods does not apply.</p>
   <p>13.2 <strong>Business customers:</strong> the state courts located in Sheridan County, Wyoming, and the United States District Court for the District of Wyoming have exclusive jurisdiction over disputes arising out of or relating to these Terms or StartFund.</p>
   <p>13.3 <strong>Consumers:</strong> if you are a consumer, the choice of Wyoming law does not deprive you of the protection of the mandatory provisions of the law of the country where you have your habitual residence. As a consumer, you may bring proceedings against us either in Wyoming or in the courts of the place where you live, and proceedings against you may only be brought in the courts of the place where you live.</p>
   <p>13.4 Please contact us first at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> so we can try to resolve any concern.</p>
   <p>13.5 <strong>Consumer dispute resolution:</strong> The European Commission&apos;s online dispute resolution platform was discontinued on 20 July 2025. We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.</p>
  </section>
  <section>
   <h2>14. Changes to These Terms</h2>
   <p>14.1 We may change these Terms where there is a valid reason, for example changes in the law, court decisions, security requirements, or changes to StartFund, and only if the change is reasonable for you and does not shift the balance of the contract to your disadvantage.</p>
   <p>14.2 We will tell you about any change by email, and in StartFund, at least 6 weeks before it takes effect. The notice will describe the change and the date it takes effect, and point out your rights under 14.3 and 14.4.</p>
   <p>14.3 If you do not agree with a change, you can object by email to hello@ironvale.llc before it takes effect. You can also terminate your contract, free of charge, with effect from the date the change would take effect. If you are a paying subscriber, we will refund any prepaid amount for the period after termination.</p>
   <p>14.4 Changes to prices or to our main obligations, and any other material change to the core of the contract, take effect for you only if you expressly agree to them, for example by clicking &quot;Accept&quot; in StartFund or by email. If you do not agree, your contract continues on the existing terms, or either of us may end it at the end of the current billing period.</p>
   <p>14.5 Changes required by law, or that only benefit you, may take effect earlier, and we will tell you about them.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
