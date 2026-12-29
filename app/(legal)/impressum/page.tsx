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
   <p>30 N Gould St, Ste 100<br/>
   Sheridan, WY 82801<br/>
   United States</p>
   <p>Mailing address: 30 N Gould St, Ste R<br/>
   Sheridan, WY 82801<br/>
   United States</p>
   <p>Principal office: Nagpur, Maharashtra, India</p>
  </section>
  <section>
   <h2>Vertreten durch / Represented by</h2>
   <p>Pratibha Borkar, sole member</p>
  </section>
  <section>
   <h2>Kontakt / Contact</h2>
   <p>Email: <a href="mailto:hello@ironvale.llc">hello@ironvale.llc</a></p>
  </section>
  <section>
   <h2>Registereintrag / Register entry</h2>
   <p>Registered with the Wyoming Secretary of State<br/>
   Filing number: 2026-002104341</p>
  </section>
  <section>
   <h2>Verbraucherstreitbeilegung / Consumer dispute resolution (§ 36 VSBG)</h2>
   <p>We are neither willing nor obliged to take part in dispute resolution proceedings before a consumer arbitration board.</p>
   <p>Wir sind nicht bereit oder verpflichtet, an Streitbeilegungsverfahren vor einer Verbraucherschlichtungsstelle teilzunehmen.</p>
  </section>
 </LegalPage>;
}
