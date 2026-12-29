import type { Metadata } from "next";
import { LegalPage } from "../../legal-page";

export const metadata:Metadata={
 title:"Impressum — Startfund",
 description:"Provider information for Startfund pursuant to § 5 DDG.",
};

export default function Impressum(){
 return <LegalPage title="Impressum" summary="Angaben gemäß § 5 DDG / Information pursuant to § 5 DDG.">
  <section>
   <h2>Angaben gemäß § 5 DDG / Information pursuant to § 5 DDG</h2>
   <p><strong>Ironvale Technologies LLC</strong><br/>
   Limited Liability Company (Wyoming, USA)</p>
   <p>[REGISTERED ADDRESS]<br/>
   [CITY, STATE ZIP]<br/>
   United States</p>
  </section>
  <section>
   <h2>Vertreten durch / Represented by</h2>
   <p>[REPRESENTATIVE — TO BE DECIDED BY SARTHI]</p>
  </section>
  <section>
   <h2>Kontakt / Contact</h2>
   <p>Email: <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a><br/>
   [CONTACT FORM URL, IF ANY]</p>
  </section>
  <section>
   <h2>Registereintrag / Register entry</h2>
   <p>Registered with the Wyoming Secretary of State<br/>
   Filing number: [WYOMING FILING NUMBER]</p>
  </section>
  <section>
   <h2>Umsatzsteuer-Identifikationsnummer / VAT ID (§ 27a UStG)</h2>
   <p>[VAT ID, ONLY IF IRONVALE HAS ONE]</p>
  </section>
  <section>
   <h2>Verbraucherstreitbeilegung / Consumer dispute resolution (§ 36 VSBG)</h2>
   <p>We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.</p>
   <p>Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
  </section>
 </LegalPage>;
}
