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
   <p>Startfund is a funding-discovery service operated by Ironvale Technologies LLC (“Ironvale,” “we,” “us,” or “our”), a Wyoming limited liability company located at 30 N Gould Street, Sheridan, WY 82801, USA. In public and payment contexts, Ironvale Technologies LLC uses the name Ironvale LLC.</p>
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
   <p>Subscriptions automatically renew each month at the then-current price until you cancel. By subscribing, you authorize recurring monthly charges to your payment method through Stripe. We may change subscription prices and will give notice before a change takes effect; the new price applies to billing periods after that notice. The public and payment name for Startfund is Ironvale LLC, and charges may appear on your bank or card statement as “IRONVALE LLC.”</p>
   <p>You can cancel at any time using the Manage billing button in Startfund or the Stripe Customer Portal. Cancellation stops future renewals, and you keep access to your paid plan through the end of the paid period. Cancellation does not automatically refund amounts already paid. Refunds are governed by our <Link href="/refund-policy">Refund Policy</Link>.</p>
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
   <h2>11. Disclaimers</h2>
   <p>Startfund is provided “as is” and “as available,” without warranties of any kind, whether express, implied, or statutory, including warranties of merchantability, fitness for a particular purpose, title, non-infringement, accuracy, and uninterrupted or error-free operation. We do not warrant that Startfund or any funding information will meet your requirements or produce any particular result.</p>
   <p>Some jurisdictions do not allow certain warranty exclusions, so some of these exclusions may not apply to you.</p>
  </section>
  <section>
   <h2>12. Limitation of Liability</h2>
   <p>To the fullest extent permitted by law, Ironvale Technologies LLC and its officers, directors, employees, agents, and service providers will not be liable for any indirect, incidental, special, consequential, or punitive damages, or for lost profits, revenues, data, goodwill, or funding opportunities, arising out of or related to Startfund or these Terms, even if we were advised of the possibility of such damages.</p>
   <p>To the fullest extent permitted by law, our total aggregate liability for all claims arising out of or related to Startfund or these Terms will not exceed the greater of (a) the amount you paid Ironvale for Startfund in the 12 months before the event giving rise to the claim or (b) USD $100. Some jurisdictions do not allow certain limitations of liability, so some of these limits may not apply to you.</p>
  </section>
  <section>
   <h2>13. Governing Law</h2>
   <p>These Terms and any dispute arising out of or relating to them or Startfund are governed by the laws of the State of Wyoming, USA, without regard to conflict-of-law rules. The state and federal courts located in Wyoming will have exclusive jurisdiction over any such dispute, unless applicable law requires otherwise.</p>
  </section>
  <section>
   <h2>14. Changes to These Terms</h2>
   <p>We may update these Terms from time to time. When we do, we will post the revised Terms on this page and update the effective date. If the changes are material, we will provide additional notice where appropriate. Your continued use of Startfund after the updated Terms take effect means you accept the revised Terms. If you do not agree, stop using Startfund and cancel any paid subscription.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
