import {profileSchema,type Opportunity,type Profile} from "../lib/domain";

type Case={id:string;split:"development"|"held-out";profile:Profile;grades:Record<string,1|2|3>;excluded?:string[]};
type Labels=[primary:string[],secondary?:string[],related?:string[]];
function label(id:string,split:Case["split"],location:string,stage:Profile["stage"],needs:Profile["needs"],
 sector:string,description:string,labels:Labels,excluded?:string[]):Case{
 const [primary,secondary=[],related=[]]=labels;
 return {id,split,profile:profileSchema.parse({name:id,companyCountry:location.slice(0,2),
  companySubdivision:location.includes("-")?location:undefined,stage,needs,sector,description}),
 grades:Object.fromEntries([...related.map(key=>[key,1] as const),...secondary.map(key=>[key,2] as const),
  ...primary.map(key=>[key,3] as const)]),excluded};
}

export const evaluationDate="2026-12-01T12:00:00.000Z";
const dev="development", held="held-out";
const grant=["Grant"] as const;
const accel=["Accelerator"] as const;
const vc=["VC"] as const;
export const fundingCases=[
 label("us-california-energy",dev,"US-CA","Seed",["Grant","Accelerator"],"Energy efficiency","Demonstrating wastewater heat recovery for factories on the California electric grid.",
  [["us-ca-epic"],["elemental","climate-kic"],["us-ca-grants","nsf-seed"]]),
 label("us-new-york-commercialization",dev,"US-NY","Seed",[...grant],"Robotics","An existing federal SBIR awardee bringing machine-vision research into commercial manufacturing.",
  [["us-ny-img"],["nsf-seed"]]),
 label("us-texas-export",dev,"US-TX","Growth",[...grant],"International trade","A Texas machinery exporter needs help with foreign trade shows and entering new markets.",
  [["us-tx-step"]]),
 label("us-preseed-hardtech",dev,"US","Pre-seed",[...vc],"Hardware","We prototype a low-cost industrial radar sensor and plan to manufacture the physical product.",
  [["pre-seed-bolt"],["hcvc"],["pear"]]),
 label("us-washington-export",dev,"US-WA","Growth",[...grant],"Export market entry","Washington State manufacturer seeks vouchers to enter international markets and meet buyers.",
  [["us-wa-step"]]),
 label("us-massachusetts-sbir",held,"US-MA","Seed",[...grant],"Medical devices","Massachusetts diagnostics startup with a Phase II SBIR award commercializes a diagnostic sensor.",
  [["us-ma-start"],["nsf-seed"]]),
 label("us-fintech-accelerator",held,"US","Seed",[...accel],"Fintech","Digital payments and banking reconciliation for small merchants; wants a payment-network partner.",
  [["mastercard-start-path"],["ts","yc"],["a16z-speedrun"]]),
 label("de-research-spinout",dev,"DE","Pre-seed",["Grant","VC"],"Robotics","German university spinout commercializing robotics for industrial manufacturing.",
  [["exist","htgf"],["hcvc"],["pre-seed-bolt"]]),
 label("de-clean-heat",dev,"DE","Seed",[...accel],"Clean energy","Industrial decarbonisation by electrifying heat intensive manufacturing facilities.",
  [["innoenergy","climate-kic"],["ts"]]),
 label("de-open-maintainers",dev,"DE","Seed",[...grant],"Open source infrastructure","Maintaining open-source package repositories, build pipelines and critical digital infrastructure.",
  [["sovereign-tech-fund","nlnet-codesupply"],["nlnet-restack"]]),
 label("de-compliance-fintech",dev,"DE","Seed",[...vc],"Financial technology","Enterprise fintech SaaS for finance operations and digital payments compliance.",
  [["fin-capital","qed-investors"],["ribbit-capital"]]),
 label("de-idea-lab",dev,"DE","Idea",[...grant],"Materials research","University lab needs a spinout grant for an early material coating feasibility prototype.",
  [["exist"]]),
 label("de-growth-storage",held,"DE","Growth",[...accel],"Energy storage","Revenue stage company scaling commercial energy storage and industrial electricity efficiency.",
  [["innoenergy","climate-kic"]],["yc","ts"]),
 label("de-seed-investment",held,"DE","Seed",[...vc],"Industrial software","Deep tech efficiency software for automated manufacturing and robotics, selling to German industry.",
  [["htgf"],["hcvc","lowercarbon"],["pear"]]),
 label("eu-iledefrance-prototype",dev,"FR-IDF","Pre-seed",[...grant],"Deep tech","Paris-based research team tests a prototype for digital technology manufacturing.",
  [["fr-innovup","fr-french-tech"],["fr-2030"]]),
 label("eu-ireland-research",dev,"IE","Seed",[...grant],"Product research","Irish company seeks a voucher to develop a product prototype with a local university knowledge provider.",
  [["ie-voucher"]]),
 label("eu-spanish-proprietary-tech",dev,"ES","Seed",[...grant],"Commercialization","Spanish small company developing proprietary technology for industrial sensors needs commercialization support.",
  [["es-neotec"]]),
 label("eu-french-manufacturing",dev,"FR","Growth",[...grant],"Manufacturing decarbonisation","Industrial scale-up applies clean energy technology to manufacturing to reduce emissions.",
  [["fr-2030"]],["fr-french-tech"]),
 label("eu-nordic-climate",dev,"SE","Seed",["Accelerator","VC"],"Climate hardware","Equipment that improves industrial resource efficiency and cuts waste and carbon emissions.",
  [["climate-kic","innoenergy"],["lowercarbon","hcvc"]]),
 label("eu-open-repackaging",held,"NL","Seed",[...grant],"Open source packaging","Open source maintainers improve build pipelines, packaging and distribution of public software.",
  [["nlnet-codesupply","nlnet-restack"],["sovereign-tech-fund"]]),
 label("eu-french-health-prototype",held,"FR-IDF","Idea",[...grant],"Medical deep tech","Paris startup needs feasibility funding for an initial healthcare hardware prototype.",
  [["fr-french-tech"],["fr-2030"],["fr-innovup"]]),
 label("uk-scottish-scale",dev,"GB-SCT","Growth",[...grant],"Product implementation","Glasgow company is scaling implementation and commercialization of an innovative product.",
  [["gb-scot-scale"]]),
 label("uk-welsh-research",dev,"GB-WLS","Seed",[...grant],"Research and development","Welsh company needs research, product development and commercialization support for a new component.",
  [["gb-wales-smart"]]),
 label("uk-northern-irish-project",dev,"GB-NIR","Seed",[...grant],"Innovation","Northern Irish business commercializes product development and feasibility research.",
  [["gb-ni-innovation"]]),
 label("uk-english-rural",dev,"GB-ENG","Growth",[...grant],"Rural enterprise","Rural English business seeks capital investment through its local council.",
  [["gb-eng-rural"]]),
 label("uk-developer-tooling",dev,"GB","Pre-seed",[...accel],"Developer tools","AI developer infrastructure and software prototyping; open to global accelerator programs.",
  [["yc","ts","a16z-speedrun"]]),
 label("uk-financial-access",held,"GB","Seed",[...vc],"Fintech","Digital banking expands payment and credit access for underserved small businesses.",
  [["qed-investors","ribbit-capital"],["fin-capital"]]),
 label("uk-scottish-industrial-heat",held,"GB-SCT","Seed",["Grant","Accelerator"],"Industrial decarbonization","Scottish enterprise commercializes heat efficiency hardware for manufacturing.",
  [["gb-scot-scale","climate-kic"],["innoenergy"]]),
];

export function evaluationEligible(item:Opportunity,c:Case){
 const location=c.profile.companySubdivision, country=c.profile.companyCountry!;
 const eu=["AT","BE","BG","HR","CY","CZ","DE","DK","EE","ES","FI","FR","GR","HU","IE","IT","LT","LU","LV","MT","NL","PL","PT","RO","SE","SI","SK"];
 if(c.excluded?.includes(item.id)||item.sourceClosed||item.status==="Closed")return false;
 if(item.deadline&&item.status!=="Late applications"&&(item.deadline.includes("T")?
  Date.parse(item.deadline)<=Date.parse(evaluationDate):item.deadline<evaluationDate.slice(0,10)))return false;
 if(item.subdivisions?.length)return Boolean(location&&item.subdivisions.includes(location));
 if(item.countries?.length)return item.countries.includes(country);
 if(item.kind!=="Grant"&&item.kind!=="Tender")return true;
 return item.region==="Global"||(item.region==="EU"?eu.includes(country):country===(item.region==="UK"?"GB":item.region));
}
