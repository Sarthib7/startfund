import type { Metadata } from "next";
import { LegalContact, LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Privacy Policy — Startfund",
 description:"How Ironvale Technologies LLC collects, uses, and shares personal data for Startfund.",
};

export default function PrivacyPolicy(){
 return <LegalPage title="Privacy Policy" summary="This Privacy Policy explains what personal data Startfund collects, how we use it, and the choices and rights available to you.">
  <section>
   <h2>1. Controller and contact</h2>
   <p>The controller responsible for the processing of personal data described in this policy is:</p>
   <p>Ironvale Technologies LLC, a limited liability company organised under the laws of the State of Wyoming, USA<br/>
   30 N Gould St, Ste 100, Sheridan, WY 82801, United States<br/>
   Email: <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a></p>
   <p><strong>EU representative (Art. 27 GDPR)</strong></p>
   <p>Our representative in the European Union under Art. 27 GDPR is: [EU REPRESENTATIVE: NAME AND ADDRESS, TO BE APPOINTED]. You can contact our representative on all issues related to the processing of your personal data.</p>
   <p>[UK representative under Art. 27 UK GDPR, if appointed: NAME AND ADDRESS]</p>
  </section>
  <section>
   <h2>2. Personal Data We Collect</h2>
   <p>We collect personal data you provide directly, data generated when you use Startfund, and limited technical data needed to operate and secure the service.</p>
   <ul>
    <li><strong>Account email and authentication data.</strong> Your email address, account identifiers, sign-in link requests, session and authentication tokens, and related security records.</li>
    <li><strong>Profile and project details.</strong> Information you choose to provide about yourself, your company, or your project, such as company or project name, website URL, description, field or sector, stage, location and team regions, funding needs, and related preferences. If you ask us to prefill a profile from a website, we read the public pages you provide.</li>
    <li><strong>Usage and product activity.</strong> Searches and prompts you submit, matches and saved opportunities, alerts, reports and analyses you generate, plan usage and limits, feature interactions, and technical logs.</li>
    <li><strong>Support communications.</strong> Messages, feedback, problem reports, and other information you send to us, including by email at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>.</li>
    <li><strong>Billing and customer identifiers.</strong> Stripe customer and subscription identifiers, plan and subscription status, billing and invoice records, and related transaction details handled with Stripe. Stripe processes your payment card details directly; Startfund does not store full card numbers.</li>
    <li><strong>Cookies, session, and security data.</strong> Cookies and similar storage used to keep you signed in, remember preferences such as your theme choice, and protect the service; plus technical data such as IP address, browser and device details, timestamps, and request logs.</li>
   </ul>
   <h3>Cookies and similar technologies</h3>
   <p>We and our providers store information on, or read information from, your device only where this is strictly necessary to provide the service you requested, for example to keep you signed in, keep your session secure, and process billing. Under § 25(2) TDDDG, this does not require consent. We also use a cookie to count free usage and apply plan limits. We do not use analytics, advertising or tracking cookies. If we introduce any storage or access that is not strictly necessary, we will ask for your consent first (§ 25(1) TDDDG) and update this policy.</p>
  </section>
  <section>
   <h2>3. How We Use Personal Data</h2>
   <p>We use personal data to:</p>
   <ul>
    <li>provide, operate, maintain, and secure Startfund, including creating and managing accounts and authenticating you;</li>
    <li>store your profile and project details, generate matches and rankings, and deliver alerts, reports, and other features you request;</li>
    <li>process subscriptions and payments through Stripe and maintain your plan status and usage limits;</li>
    <li>send you service messages and the alerts or digests you request, and respond to support requests;</li>
    <li>monitor, debug, prevent fraud and abuse, enforce our Terms, and maintain the security and reliability of Startfund;</li>
    <li>understand and improve how Startfund is used and performs; and</li>
    <li>comply with applicable law and legal process.</li>
   </ul>
   <p>When you request an AI-assisted feature, such as a written analysis of your matches, we send the relevant profile or project details and prompt to an AI model provider to generate the output you requested.</p>
   <h3>Legal bases</h3>
   <div className="legal-table-wrap">
    <table>
     <caption>Purposes and Art. 6(1) GDPR legal bases</caption>
     <thead><tr><th scope="col">Purpose</th><th scope="col">Data</th><th scope="col">Legal basis (Art. 6(1) GDPR)</th></tr></thead>
     <tbody>
      <tr><td>Creating your account, sign-in links, sessions</td><td>Account email and authentication data</td><td>(b) performance of a contract</td></tr>
      <tr><td>Storing your profile, generating matches, rankings, reports and alerts</td><td>Profile, project details, usage</td><td>(b) contract</td></tr>
      <tr><td>AI-assisted analyses you request</td><td>Profile, project details, prompts</td><td>(b) contract</td></tr>
      <tr><td>Subscriptions, payments, invoices</td><td>Billing data</td><td>(b) contract; (c) legal obligation for tax and accounting records</td></tr>
      <tr><td>Security, fraud and abuse prevention, debugging</td><td>Cookies, technical and log data</td><td>(f) legitimate interest in keeping StartFund secure and working</td></tr>
      <tr><td>Improving StartFund</td><td>Usage and product activity</td><td>(f) legitimate interest in improving the service</td></tr>
      <tr><td>Weekly digests and funding alerts</td><td>Email, preferences</td><td>(b) contract, where part of your plan; otherwise (a) consent</td></tr>
      <tr><td>Support, feedback, disputes</td><td>Support communications</td><td>(b) contract, or (f) legitimate interest in handling requests</td></tr>
      <tr><td>Publishing a report you choose to share</td><td>Report snapshot</td><td>(b) contract, at your request</td></tr>
     </tbody>
    </table>
   </div>
   <p>Where we rely on legitimate interests, you can object under Art. 21 GDPR.</p>
  </section>
  <section>
   <h2>4. How We Share Personal Data</h2>
   <p>We use service providers that process personal data on our behalf under data processing agreements (Art. 28 GDPR):</p>
   <div className="legal-table-wrap">
    <table>
     <caption>Recipients and processors</caption>
     <thead><tr><th scope="col">Provider</th><th scope="col">Purpose</th><th scope="col">Location of processing</th></tr></thead>
     <tbody>
      <tr><td>Stripe</td><td>Payments, subscriptions, billing</td><td>[COUNTRY/REGION, TO BE CONFIRMED]</td></tr>
      <tr><td>Vercel</td><td>Hosting the StartFund app</td><td>[COUNTRY/REGION, TO BE CONFIRMED] (edge evidence: iad1)</td></tr>
      <tr><td>Railway</td><td>Hosting the MCP upstream, where used</td><td>[COUNTRY/REGION, TO BE CONFIRMED]</td></tr>
      <tr><td>Turso</td><td>Storing accounts, profiles, usage and reports</td><td>[COUNTRY/REGION, TO BE CONFIRMED]</td></tr>
      <tr><td>Resend</td><td>Sign-in links, alerts, digests, service emails</td><td>[COUNTRY/REGION, TO BE CONFIRMED]</td></tr>
      <tr><td>[AI MODEL PROVIDER(S) USED IN PRODUCTION]</td><td>AI-assisted analyses and profile drafts you request</td><td>[COUNTRY/REGION]</td></tr>
     </tbody>
    </table>
   </div>
   <p>Anyone who has the link to a report you publish with the share function can view that report. Shared report pages are excluded from search engines in our robots.txt, but they are not access-controlled. You can have a shared report deleted by emailing <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> with the link.</p>
   <p>We may also disclose personal data when required by law or legal process, to protect the rights, safety, or security of Startfund, our users, or others, or in connection with a merger, acquisition, financing, or sale of all or part of our business. Startfund may link to third-party websites and programs that we do not control; their own privacy policies apply to your use of those services.</p>
  </section>
  <section>
   <h2>5. No Sale of Personal Data</h2>
   <p>We do not sell your personal data. We share personal data only as described in this Privacy Policy.</p>
  </section>
  <section>
   <h2>6. How long we keep information</h2>
   <div className="legal-table-wrap">
    <table>
     <caption>Retention periods</caption>
     <thead><tr><th scope="col">Data</th><th scope="col">Retention</th></tr></thead>
     <tbody>
      <tr><td>Account, profile, saved matches, reports and shared report snapshots</td><td>While your account is active. After you delete content or close your account, deleted within [30] days, except as below</td></tr>
      <tr><td>Backups</td><td>Overwritten within [30] days</td></tr>
      <tr><td>Server and security logs</td><td>[30] days</td></tr>
      <tr><td>Support communications</td><td>[24] months after the request is closed</td></tr>
      <tr><td>Invoices, payment and accounting records</td><td>8 years, where German retention rules apply (§ 147(3) AO, § 257(4) HGB, § 14b(1) UStG), or as long as other applicable tax law requires [US RECORD-KEEPING PERIOD, TO BE CONFIRMED]</td></tr>
      <tr><td>Records of consent and withdrawal</td><td>[3] years after the end of the year in which the contract ended, or longer if needed for legal claims</td></tr>
      <tr><td>Anonymous visitor usage records</td><td>[PERIOD]</td></tr>
     </tbody>
    </table>
   </div>
  </section>
  <section>
   <h2>7. Security</h2>
   <p>We use administrative, technical, and organizational measures designed to protect personal data, including access controls, authenticated sessions, and encrypted connections. No method of transmission over the internet or method of storage is completely secure, and we cannot guarantee absolute security. If you believe your account or personal data has been compromised, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>.</p>
  </section>
  <section>
   <h2>8. Your Rights</h2>
   <p>Depending on your location, you may have rights regarding your personal data, including the right to access your personal data, correct inaccurate data, delete data, export or receive a copy of data in a portable format, object to or restrict certain processing, and withdraw consent where processing is based on consent.</p>
   <p>You also have the right to object at any time, on grounds relating to your particular situation, to processing based on legitimate interests (Art. 21 GDPR), and the right to lodge a complaint with a data protection supervisory authority, in particular in the EU member state where you live, work, or where the alleged infringement took place (Art. 77 GDPR). For Berlin, this is the Berlin Commissioner for Data Protection and Freedom of Information [confirm competent authority]. We respond to requests within one month (Art. 12(3) GDPR).</p>
   <p>To exercise these rights, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>. We may need to verify your identity before acting on a request. We will respond as required by applicable law, and some rights may be limited by law or by the rights of others.</p>
  </section>
  <section>
   <h2>9. Minimum age</h2>
   <p>StartFund is not intended for anyone under 18. We do not knowingly collect personal data from children. If you believe a person under 18 has provided personal data to StartFund, contact us at hello@ironvale.llc and we will delete it.</p>
  </section>
  <section>
   <h2>10. International transfers</h2>
   <p>We are based in the United States, and some of our providers process personal data in the United States or other countries outside the EU/EEA and UK. Where we transfer personal data from the EU/EEA or UK to a country without an adequacy decision, we rely on:</p>
   <ul>
    <li>the EU–US Data Privacy Framework, and the UK Extension to it, where the recipient is certified under it; or otherwise</li>
    <li>the European Commission&apos;s Standard Contractual Clauses (Implementing Decision (EU) 2021/914), together with the UK International Data Transfer Addendum where UK data is transferred.</li>
   </ul>
   <p>You can ask us for a copy of the safeguards by emailing hello@ironvale.llc.</p>
  </section>
  <section>
   <h2>Automated decision-making</h2>
   <p>StartFund ranks and scores funding opportunities automatically to show you matches. These rankings are suggestions about programmes, not decisions about you, and they have no legal or similarly significant effect on you (Art. 22 GDPR). We do not make decisions about you based solely on automated processing.</p>
  </section>
  <section>
   <h2>11. Changes to This Privacy Policy</h2>
   <p>We may update this Privacy Policy when our processing changes. We will post the updated policy with a new &quot;Last updated&quot; date. If a change materially affects how we use your personal data, we will tell you by email or in StartFund before it takes effect. This policy is information about our processing; it is not a contract you accept by using StartFund.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
