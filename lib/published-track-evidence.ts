import {randomUUID} from "node:crypto";
import {db} from "./database";
import {evidenceObservationWrite,evidenceSourceWrite} from "./evidence-ingest";

export type PublishedTrackEvidence={
 id:string;programId:string;source:string;market:string;url:string;asOf:string;
 awards?:{count:number;basis:string};commitment?:{amount:number;currency:"EUR"|"GBP";basis:string};outcome?:string;rights:string;
};

const reviewedAt="2026-12-06";
const published:PublishedTrackEvidence[]=[
 {id:"eic-accelerator-2026-11-16",programId:"eic-accelerator",source:"European Innovation Council",market:"EU",
  url:"https://eic.ec.europa.eu/news/european-innovation-council-selects-35-deep-tech-companies-its-accelerator-support-2026-11-16_en",
  asOf:"2026-11-16",commitment:{amount:84_000_000,currency:"EUR",basis:"Proposed grants for 35 selected companies in the November 2026 announcement"},
  outcome:"35 companies selected from 453 full proposals; 32 were to be assessed for equity. Selection does not establish payment or investment.",
  rights:"European Commission reuse notice; factual figures only, no third-party media."},
 {id:"exist-egs-monitoring-2025",programId:"exist-gruenderstipendium",source:"EXIST Monitoring",market:"DE",
  url:"https://exist.de/wp-content/uploads/2026/06/EGS_Monitoringbericht_2025.pdf#page=8",asOf:"2026-01-05",
  awards:{count:3331,basis:"Approvals in the 2007–2025 monitoring report"},
  commitment:{amount:368_200_000,currency:"EUR",basis:"Funding reported for approvals from 2007 through 2025; payout timing not reported"},
  outcome:"The monitoring report records 2,695 company formations through 2025 (summary, page 4); program monitoring, not an independent outcome or attribution measure.",
  rights:"Official program monitoring; factual aggregate figures with attribution, no report text or images."},
 {id:"innovate-uk-space-forge-2026",programId:"innovate-uk-competitions",source:"UKRI case study",market:"UK",
  url:"https://www.ukri.org/who-we-are/how-we-are-doing/research-outcomes-and-impact/innovate-uk/the-startup-building-factories-in-space/",
  asOf:"2026-10-27",awards:{count:1,basis:"Documented in the published case study"},
  commitment:{amount:95_000,currency:"GBP",basis:"Rounded lower bound: UKRI describes the Project Fielder grant as just over £95,000"},
  outcome:"UKRI describes one funded company, Space Forge, progressing from Project Fielder to its ForgeStar-1 mission. This selected case is not a portfolio success rate.",
  rights:"UKRI public case study; factual figures and links with attribution, no article text or images."},
];
const version="reviewed-track-evidence-v1";
export async function savePublishedTrackEvidence(){
 const store=await db(),run=randomUUID();
 await store.batch(published.flatMap(record=>[
  evidenceSourceWrite(record.source,[record.market],true,version,record.rights),
  evidenceObservationWrite({source:record.source,id:record.id,url:record.url,observed:record.asOf,fetchedAt:reviewedAt,
   rights:record.rights,version,run,material:record}),
 ]));
}
export async function publishedTrackEvidence(ids:string[]){
 const store=await db();
 const rows=await store.all(`SELECT o.data FROM evidence_observations o WHERE o.parser_version=?
  AND o.source IN (${published.map(()=>"?").join(",")}) AND json_extract(o.data,'$.programId') IN (${ids.map(()=>"?").join(",")})
  AND o.seq=(SELECT max(p.seq) FROM evidence_observations p WHERE p.source=o.source AND p.record_id=o.record_id)`,version,...published.map(record=>record.source),...ids);
 return rows.map(row=>JSON.parse(String(row.data)) as PublishedTrackEvidence);
}
