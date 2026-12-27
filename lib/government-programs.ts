import type { Opportunity } from "./domain";
import { recentlyChecked,withOffers } from "./program-offers";

type Program = [id:string,title:string,location:string,currency:Opportunity["currency"],url:string,description:string,eligibility:string,generic?:boolean];
const programs:Program[]=[
 ["fr-french-tech","Bourse French Tech","FR","EUR","https://bpifrance-creation.fr/encyclopedie/aides-a-creation-a-reprise-dentreprise/synthese-aides-a-creation-profil/aides-porteurs","Feasibility and research funding for innovative early-stage technology projects.","Check French establishment and project-stage rules.",true],
 ["fr-2030","France 2030 — innovation funding","FR","EUR","https://anr.fr/fr/france-2030/france-2030/","Research and development funding including industrial decarbonisation, healthcare and digital technologies.","Calls and applicant requirements vary by program."],
 ["fr-innovup","Innov’up","FR-IDF","EUR","https://www.iledefrance.fr/aides-et-appels-a-projets/innovup","Innovation support for feasibility, development and experimentation; support may mix grants and other funding.","Check establishment or project activity in Île-de-France.",true],
 ["in-seed-fund","Startup India Seed Fund Scheme","IN","INR","https://seedfund.startupindia.gov.in/","Prototype, proof-of-concept and product-trial grants via approved incubators; later support can use other instruments.","Check DPIIT recognition, incubator rules and current intake.",true],
 ["in-nidhi","DST NIDHI — prototype and seed support","IN","INR","https://nidhi.dst.gov.in/","Technology prototype and product development support through participating incubators.","Check which NIDHI component offers grants and its applicant criteria.",true],
 ["in-birac","BIRAC Biotechnology Ignition Grant","IN","INR","https://birac.nic.in/big.php","Biotechnology, medical devices and healthcare proof of concept.","Check Indian registration and biotechnology innovation requirements."],
 ["in-elevate","Karnataka ELEVATE Grant-in-Aid","IN-KA","INR","https://elevate.startupkarnataka.in/","Early-stage proof-of-concept support for innovative startups.","Check Karnataka registration rules for the state call; other ELEVATE calls have separate rules.",true],
 ["in-ksum","Kerala Startup Mission Innovation Grant","IN-KL","INR","https://startupmission.kerala.gov.in/storage/reports/cbc6e84d-e071-4ac5-a5a1-e19bb5e86dc9.pdf","Innovation grants for technology product development, prototyping and early commercialization.","Check Kerala Startup Mission registration and current calls.",true],
 ["in-tanseed","Tamil Nadu Startup Seed Fund (TANSEED)","IN-TN","INR","https://startuptn.in/","Equity-linked startup grant for innovation and prototype development; see StartupTN for TANSEED.","Check Tamil Nadu registration, DPIIT recognition and current cohort terms.",true],
 ["gb-scot-scale","Scottish Enterprise Scaling Implementation Innovation Grant","GB-SCT","GBP","https://findbusinesssupport.gov.scot/service/funding/scaling-implementation-innovation-grant","Implementation and scale-up of innovative products and services.","Check Scottish Enterprise coverage and implementation requirements.",true],
 ["gb-wales-smart","Welsh Government SMART Innovation Funding","GB-WLS","GBP","https://businesswales.gov.wales/topics-and-guidance/develop-innovative-ideas-organisations-products-or-services/access-funding-and-support/our-funding-and-support/smart-innovation-funding","Research, development and commercialisation support for innovative businesses.","Check business activity in Wales and applicable funding terms.",true],
 ["gb-ni-innovation","Invest Northern Ireland — innovation grants","GB-NIR","GBP","https://www.investni.com/support-for-business/innovation-support","Innovation support and grants for Northern Ireland businesses.","Check Invest NI’s individual scheme, establishment and eligibility criteria.",true],
 ["gb-eng-rural","Rural England Prosperity Fund","GB-ENG","GBP","https://www.gov.uk/government/publications/rural-england-prosperity-fund-prospectus","Capital grants through participating English councils for rural small businesses and rural enterprise projects.","Check whether your council is participating and whether any round is available."],
 ["us-ca-epic","California Energy Commission — EPIC funding","US-CA","USD","https://www.energy.ca.gov/programs-and-topics/programs/electric-program-investment-charge-epic-program","Clean energy, energy efficiency, electricity and climate technology research and demonstration grants.","Check California ratepayer benefit and solicitation-specific requirements."],
 ["us-ca-grants","California Grants Portal — business grants directory","US-CA","USD","https://www.grants.ca.gov/","Official directory of California agency grants. Filter by business eligibility; some listings use other funding instruments.","Check California presence, grant type and eligibility on the individual program.",true],
 ["us-ny-img","New York Innovation Matching Grants","US-NY","USD","https://esd.ny.gov/innovation-matching-grants-program","Matching funds for research and product commercialization for federal SBIR or STTR awardees.","Requires New York operations and a qualifying federal award."],
 ["us-ma-start","Massachusetts MassVentures START Grant Program","US-MA","USD","https://www.mass.gov/news/massventures-opens-start-grant-applications-to-help-startups-translate-research-into-companies-and-jobs","Commercialization funding for research-intensive Massachusetts startups.","Requires a qualifying federal Phase II SBIR or STTR award; source describes a previous round."],
 ["us-tx-step","Texas STEP Export Assistance","US-TX","USD","https://texasagriculture.gov/Grants-Services/STEP","Export grants for small businesses including foreign trade shows and export development.","Check Texas operations, trade eligibility, and intake dates."],
 ["us-wa-step","Washington State STEP Export Vouchers","US-WA","USD","https://www.commerce.wa.gov/export-assistance/export-vouchers/","Export marketing and international business development for small businesses.","Check Washington operations and export activity rules."],
 ["ie-voucher","Enterprise Ireland Innovation Voucher","IE","EUR","https://www.enterprise-ireland.com/en/supports/innovation-voucher","Vouchers for small companies to work with public knowledge providers on technical innovation.","Check Irish company and research-partner requirements."],
 ["es-neotec","Spain CDTI NEOTEC","ES","EUR","https://www.cdti.es/ayudas/ayudas-neotec-2026","Technology startup funding for innovative small companies developing proprietary technology.","Check Spanish establishment and call-specific requirements.",true],
 ["au-igp","Australia Industry Growth Program","AU","AUD","https://business.gov.au/Grants-and-Programs/Industry-Growth-Program","Commercialisation and growth grants for innovative SMEs in priority industry areas.","Check Australian registration, advisory prerequisites and current availability."],
 ["sg-founder","Startup SG Founder","SG","SGD","https://www.startupsg.gov.sg/programmes/4894/startup-sg-founder","Startup grant and mentorship for eligible first-time entrepreneurs.","Check Singapore incorporation, founder and accredited mentor requirements.",true],
];
type Focus=[Opportunity["targetStages"],string[]];
const focus:Record<string,Focus>={
 "fr-french-tech":[["Idea","Pre-seed"],["feasibility","prototype","deep tech"]],
 "fr-2030":[undefined,["industrial decarbonisation","clean energy","manufacturing","healthcare","digital technology"]],
 "fr-innovup":[["Pre-seed","Seed"],["feasibility","experimentation","prototype","product development"]],
 "in-seed-fund":[["Idea","Pre-seed"],["proof of concept","prototype","product trials"]],
 "in-nidhi":[["Pre-seed","Seed"],["prototype","product development","commercialization"]],
 "in-birac":[["Idea","Pre-seed"],["biotechnology","medical devices","healthcare"]],
 "in-elevate":[["Pre-seed","Seed"],["proof of concept","prototype","technology"]],
 "in-ksum":[["Idea","Pre-seed","Seed"],["prototype","product development","commercialization"]],
 "in-tanseed":[["Pre-seed","Seed"],["prototype","product development","commercialization"]],
 "gb-scot-scale":[["Seed","Growth"],["commercialization","product implementation","scale-up"]],
 "gb-wales-smart":[undefined,["research","product development","commercialisation"]],
 "gb-ni-innovation":[undefined,["research","product development","commercialisation"]],
 "gb-eng-rural":[["Seed","Growth"],["rural enterprise","capital investment"]],
 "us-ca-epic":[["Seed","Growth"],["clean energy","electricity","energy efficiency","climate technology"]],
 "us-ca-grants":[undefined,[]],
 "us-ny-img":[["Seed","Growth"],["product commercialization","research","SBIR","STTR"]],
 "us-ma-start":[["Seed","Growth"],["product commercialization","research","SBIR","STTR"]],
 "us-tx-step":[["Growth"],["export","international trade"]],
 "us-wa-step":[["Growth"],["export","international business development"]],
 "ie-voucher":[["Pre-seed","Seed"],["technical research","product development"]],
 "es-neotec":[["Pre-seed","Seed"],["proprietary technology","technology commercialization"]],
 "au-igp":[["Seed","Growth"],["commercialisation","priority industry","manufacturing"]],
 "sg-founder":[["Idea","Pre-seed"],["first-time entrepreneurs","mentorship"]],
};

// Whether each program takes applications, as its own page said on this day. Programs that aren't here weren't checked.
const verifiedAt="2026-12-27";
type Intake=Partial<Pick<Opportunity,"status"|"opensAt"|"deadline"|"deadlineNote"|"prerequisites">>;
const intake:Record<string,Intake>={
 "fr-innovup":{status:"Rolling",deadlineNote:"Apply any time of the year."},
 "ie-voucher":{status:"Rolling",deadlineNote:"Open all year."},
 "in-ksum":{status:"Rolling",deadlineNote:"The idea grant is open all year. Other grants open about once a year."},
 "us-wa-step":{status:"Rolling",deadlineNote:"Open now. The program year ends Sep 29, 2027."},
 "in-elevate":{status:"Open",deadline:"2027-01-04T11:30:00.000Z",deadlineNote:"The ELEVATE Unnati call closes Jan 4, 2027 at 5 pm India time.",
  prerequisites:["Founders from a Scheduled Caste or Scheduled Tribe who own at least 55%"]},
 // Rounds open on the 2nd Wednesday of April and October and close the next Tuesday.
 "us-ny-img":{status:"Open",opensAt:"2027-04-14",deadline:"2027-04-20T21:00:00.000Z",deadlineNote:"Opens for one week each April and October.",
  prerequisites:["A federal small business research award"]},
 // Calls open on January 1 and July 1. The page doesn't give an exact closing date.
 "in-birac":{opensAt:"2027-01-01",deadlineNote:"Calls open Jan 1 and Jul 1, for about 45 days."},
 "in-seed-fund":{status:"Closed",deadline:"2026-05-31",deadlineNote:"Applications closed May 31, 2026."},
 "es-neotec":{status:"Closed",deadline:"2026-05-14",deadlineNote:"The 2026 call closed May 14, 2026."},
 "au-igp":{status:"Closed",deadline:"2026-12-11",deadlineNote:"The program closed Dec 11, 2026."},
 "us-ma-start":{status:"Closed",deadline:"2026-02-23",deadlineNote:"The last round closed Feb 23, 2026.",
  prerequisites:["A second-phase federal small business research award from the last 5 years"]},
 // These pages don't say if applications are open.
 "fr-french-tech":{deadlineNote:"No dates given. Ask Bpifrance."},
 "in-nidhi":{deadlineNote:"Each centre sets its own dates."},
 "gb-scot-scale":{deadlineNote:"No dates given. Send an enquiry first.",prerequisites:["Support from an adviser at Scottish Enterprise"]},
 "gb-ni-innovation":{deadlineNote:"The Business Innovation Grant is closed. Check the other grants."},
 "sg-founder":{deadlineNote:"No dates given.",prerequisites:["A letter of recommendation from an accredited mentor partner"]},
};

export function governmentProgramRows(fetchedAt:string):Opportunity[] {
 return programs.map(([id,title,location,currency,url,description,eligibility,generic])=>{
  const [targetStages,focusTopics]=focus[id];
  return withOffers(recentlyChecked({
  id,title,kind:"Grant",region:"Global",countries:[location.slice(0,2)],
  ...(location.includes("-")?{subdivisions:[location]}:{}),currency,url,description,eligibility,generic,
  programme:location,source:"Government program links",status:"Program link",targetStages,focusTopics,amount:null,deadline:null,fetchedAt,
  ...(intake[id]?{verifiedAt,...intake[id]}:{}),
  }));
 });
}
