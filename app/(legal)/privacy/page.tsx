import type { Metadata } from "next";
import { LegalContact, LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Privacy Policy — Startfund",
 description:"How Ironvale Technologies LLC collects, uses, and shares personal data for Startfund.",
};

export default function PrivacyPolicy(){
 return <LegalPage title="Privacy Policy" summary="This Privacy Policy explains what personal data Startfund collects, how we use it, and the choices and rights available to you.">
  <section>
   <h2>1. Scope</h2>
   <p>This Privacy Policy explains how Ironvale Technologies LLC (“Ironvale,” “we,” “us,” or “our”) collects, uses, and shares personal data when you use Startfund, including our website, app, agent skill, MCP endpoint, and related services. Startfund is a product of Ironvale Technologies LLC, 30 N Gould Street, Sheridan, WY 82801, USA. Our public and payment name is Ironvale LLC. For purposes of applicable data protection law, Ironvale Technologies LLC is responsible for the personal data described in this policy.</p>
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
  </section>
  <section>
   <h2>4. How We Share Personal Data</h2>
   <p>We share personal data with service providers that process it on our behalf and that are bound by confidentiality and data protection obligations. These providers include:</p>
   <ul>
    <li><strong>Payment processing:</strong> Stripe, to process payments, manage subscriptions, and handle billing;</li>
    <li><strong>Hosting and infrastructure providers</strong> that host Startfund and its services;</li>
    <li><strong>Database and storage providers</strong> that store account and product data;</li>
    <li><strong>Email delivery providers</strong> that send sign-in links, alerts, and service messages; and</li>
    <li><strong>AI model providers</strong>, where features you request use AI analysis to generate written output.</li>
   </ul>
   <p>We may also disclose personal data when required by law or legal process, to protect the rights, safety, or security of Startfund, our users, or others, or in connection with a merger, acquisition, financing, or sale of all or part of our business. Startfund may link to third-party websites and programs that we do not control; their own privacy policies apply to your use of those services.</p>
  </section>
  <section>
   <h2>5. No Sale of Personal Data</h2>
   <p>We do not sell your personal data. We share personal data only as described in this Privacy Policy.</p>
  </section>
  <section>
   <h2>6. Data Retention</h2>
   <p>We keep personal data only for as long as necessary to provide Startfund, maintain your account, resolve disputes, enforce our agreements, and meet legal, tax, and accounting obligations. Retention periods vary by data type and context. For example, we keep account and profile data while your account is active, billing records for as long as required by law, support communications for as long as needed to resolve and document requests, and security and request logs for a limited period. When personal data is no longer needed, we delete it or de-identify it.</p>
  </section>
  <section>
   <h2>7. Security</h2>
   <p>We use administrative, technical, and organizational measures designed to protect personal data, including access controls, authenticated sessions, and encrypted connections. No method of transmission over the internet or method of storage is completely secure, and we cannot guarantee absolute security. If you believe your account or personal data has been compromised, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>.</p>
  </section>
  <section>
   <h2>8. Your Rights</h2>
   <p>Depending on your location, you may have rights regarding your personal data, including the right to access your personal data, correct inaccurate data, delete data, export or receive a copy of data in a portable format, object to or restrict certain processing, and withdraw consent where processing is based on consent. You may also have the right to lodge a complaint with your local privacy regulator.</p>
   <p>To exercise these rights, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a>. We may need to verify your identity before acting on a request. We will respond as required by applicable law, and some rights may be limited by law or by the rights of others.</p>
  </section>
  <section>
   <h2>9. Children</h2>
   <p>Startfund is not directed to children under 13, and our Terms require users to be at least 18 years old. We do not knowingly collect personal data from children. If you believe a child has provided personal data to Startfund, contact us at <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a> and we will take appropriate steps to delete it.</p>
  </section>
  <section>
   <h2>10. International Processing</h2>
   <p>Startfund and our service providers may process and store personal data in the United States and other countries where we or our service providers operate. These countries may have data protection laws that differ from those in your location. Where required by applicable law, we use appropriate safeguards for these transfers.</p>
  </section>
  <section>
   <h2>11. Changes to This Privacy Policy</h2>
   <p>We may update this Privacy Policy from time to time. We will post the revised policy on this page and update the effective date. If the changes are material, we will provide additional notice where appropriate. Your continued use of Startfund after the updated policy takes effect means you accept the revised policy.</p>
  </section>
  <LegalContact/>
 </LegalPage>;
}
