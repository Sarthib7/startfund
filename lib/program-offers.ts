import type {Opportunity} from "./domain";
import {listingFunder} from "./funder-links";
import type {Offer} from "./offers";
import {figureOffer,isOffer,publishedFigures} from "./published-figures";

// What one company can get from the programs we list by hand, read on each program's own page. One place to review.
// Never a program budget, a pool or a sum we worked out. Loans aren't counted, because a company has to pay them back.
const checked="2026-12-27";
type Terms=[low:number|null,high:number|null,currency:string,quote:string,url:string,note?:string];
const offer=(type:Offer["type"])=>(...[low,high,currency,quote,url,note]:Terms):Offer=>({type,low,high,currency,...(note?{note}:{}),quote,checked,url});
const cash=offer("cash"),credits=offer("credits");

export const programOffers:Readonly<Record<string,readonly Offer[]>>={
 // Accelerators and grants
 "a16z-speedrun":[cash(500_000,1_000_000,"USD","Our standard deal is up to $1M: $500K for 10% upfront on a SAFE, and up to an additional $500K in your next qualifying round ($2M+) within 18 months.","https://speedrun.a16z.com/faq","For equity. $500K comes at the start. The rest needs a new round of at least $2M within 18 months.")],
 "nsf-seed":[cash(null,2_000_000,"USD","Apply for up to $2 million in seed funding with zero equity.","https://seedfund.nsf.gov/our-program/","Across all phases. The first phase pays up to $305,000.")],
 "nlnet-restack":[cash(5_000,50_000,"EUR","We are seeking project proposals between 5.000 and 50.000 €","https://nlnet.nl/restack/")],
 "nlnet-codesupply":[cash(5_000,50_000,"EUR","We are seeking project proposals between 5.000 and 50.000 €","https://nlnet.nl/codesupply/")],
 "sovereign-tech-fund":[cash(50_000,null,"EUR","The estimated cost of the proposed work must exceed €50,000 (our current minimum commission threshold).","https://www.sovereign.tech/programs/fund","Paid as a commission for agreed work on open source software.")],
 exist:[cash(null,30_000,"EUR","Sachmittel für Teams: 30.000 €","https://exist.de/programm/gruendungsstipendium/","For materials, as a team. A single founder gets up to €10,000. Each founder also gets a monthly grant.")],
 // Credits
 aws:[credits(null,200_000,"USD","Apply for up to $200,000 in AWS Activate Credits, with additional credits available for AI startups ready to scale.","https://aws.amazon.com/startups/credits/","Needs a partner such as an investor or accelerator. Self-funded startups get up to $5,000.")],
 google:[credits(null,350_000,"USD","Up to $350,000 in Cloud credits over two years.","https://cloud.google.com/startup","For AI startups with funding. Other startups get less.")],
 microsoft:[credits(null,150_000,"USD","Access up to $150K USD in Startup credits to build, test, and scale on Azure","https://www.microsoft.com/en-us/startups")],
 "vercel-startups":[credits(null,30_000,"USD","Vercel for Startups gives eligible teams up to $30,000 in Flexible Commitment Amount","https://vercel.com/startups")],
 "devin-startups":[credits(15_000,15_000,"USD","$15K in free credits hit your account.","https://devin.ai/startups","Devin also matches what you spend, up to $50K. That isn’t counted here.")],
 "databricks-startups":[credits(null,200_000,"USD","Qualifying startups can receive up to $200K in credits for Databricks and Neon.","https://www.databricks.com/product/startups")],
 "posthog-startups":[credits(50_000,50_000,"USD","$50,000 in PostHog credits for 12 months","https://posthog.com/startups")],
 "datadog-startups":[credits(null,100_000,"USD","A year of Datadog (up to $100k in credits)","https://www.datadoghq.com/partner/datadog-for-startups/")],
 "mongodb-startups":[credits(null,15_000,"USD","Accepted startups receive up to $15,000 in MongoDB Atlas credits.","https://www.mongodb.com/solutions/startups")],
 "github-startups":[credits(10_000,10_000,"USD","Eligible startups receive $10,000 in GitHub credits to use across the full GitHub Enterprise platform for up to 12 months.","https://github.com/enterprise/startups")],
 "cloudflare-startups":[credits(null,350_000,"USD","Receive up to $350,000 in credits for a year to support your startup.","https://www.cloudflare.com/startups/","The highest of three levels. Startups without outside funding get $10,000.")],
 // Government programs
 "fr-french-tech":[cash(null,30_000,"EUR","Elle peut couvrir jusqu’à 70 % des dépenses éligibles prévisionnelles dans la limite de 30 000 €.","https://bpifrance-creation.fr/encyclopedie/aides-a-creation-a-reprise-dentreprise/synthese-aides-a-creation-profil/aides-porteurs","Covers up to 70% of the costs.")],
 "fr-innovup":[cash(null,500_000,"EUR","dans la limite de 500.000€ de subvention","https://www.iledefrance.fr/aides-et-appels-a-projets/innovup","The grant part only. Loans come on top and have to be paid back.")],
 "in-nidhi":[cash(null,4_000_000,"INR","The maximum funding support to a PRAYASEE will be up to ₹40 lakh","https://cdnbbsr.s3waas.gov.in/s312b1e42dc0746f22cf361267de07073f/uploads/2026/05/20260520803129779.pdf","NIDHI PRAYAS, through an Advance PRAYAS Centre. Other centres give up to ₹20 lakh.")],
 "in-birac":[cash(null,5_000_000,"INR","successful BIG Innovators receive up to INR 50 lakh for research projects with commercialization potential","https://birac.nic.in/big.php")],
 "in-elevate":[cash(null,10_000_000,"INR","Selected startups are eligible for up to ₹1 crore in grant-in-aid support.","https://elevate.startupkarnataka.in/","The highest call. Some calls give up to ₹50 lakh.")],
 "in-ksum":[cash(null,1_500_000,"INR","amount eligible for Startups is Rs. 15 Lakh","https://startupmission.kerala.gov.in/storage/reports/cbc6e84d-e071-4ac5-a5a1-e19bb5e86dc9.pdf","Startups led by women can get ₹20 lakh.")],
 "gb-scot-scale":[cash(15_000,100_000,"GBP","The Scottish Enterprise Scaling Implementation Grant provides grants of £15,000 to £100,000, per project.","https://findbusinesssupport.gov.scot/service/funding/scaling-implementation-innovation-grant")],
 "gb-ni-innovation":[cash(5_000,20_000,"GBP","Grants range from £5,000 to £20,000 at a grant rate of 70%","https://www.investni.com/support-for-business/innovation-support/business-innovation-grant","The Business Innovation Grant. It covers 70% of the costs.")],
 "us-ny-img":[cash(null,200_000,"USD","The award for Phase II applicants, not to exceed $200,000","https://esd.ny.gov/innovation-matching-grants-program","With a federal Phase II award. Phase I companies get up to $100,000.")],
 "us-ma-start":[cash(100_000,500_000,"USD","START grants provide $100,000 to $500,000 to eligible companies","https://www.mass.gov/news/massventures-opens-start-grant-applications-to-help-startups-translate-research-into-companies-and-jobs","From the last round we could read.")],
 "us-wa-step":[cash(null,10_000,"USD","Companies can qualify for three STEP vouchers per federal fiscal year (June 30, 2026 to September 29, 2027) and up to $10,000.","https://www.commerce.wa.gov/export-assistance/export-vouchers/","For export costs.")],
 "ie-voucher":[cash(null,20_000,"EUR","Co-Funded Vouchers up to €20,000","https://www.enterprise-ireland.com/en/supports/innovation-voucher","You pay part of it. The standard voucher is worth €10,000. It pays for research help.")],
 "es-neotec":[cash(null,250_000,"EUR","con un importe máximo de subvención de 250.000 euros por beneficiario","https://www.cdti.es/ayudas/ayudas-neotec-2026","From the 2026 call, which is closed. Up to €325,000 if you hire someone with a doctorate.")],
 "au-igp":[
  cash(50_000,250_000,"AUD","grants of $50,000 to $250,000 to support early-stage commercialisation projects","https://business.gov.au/Grants-and-Programs/Industry-Growth-Program","For early projects."),
  cash(100_000,5_000_000,"AUD","grants of $100,000 to $5 million for commercialisation and growth projects.","https://business.gov.au/Grants-and-Programs/Industry-Growth-Program","For later projects."),
 ],
 "sg-founder":[cash(20_000,50_000,"SGD","for a grant amount from S$20,000 to S$50,000","https://www.startupsg.gov.sg/programmes/4894/startup-sg-founder","Founders add the same amount of their own money.")],
};
// The published figure is only a part of what the program pays, so it isn't the most a company can get.
const partial=new Set(["exist"]);

// A listing of an accelerator or investor in the funder directory takes the figures read for that funder.
export function listingOffers(id:string):readonly Offer[]{
 const funder=listingFunder(id);
 return programOffers[id]??publishedFigures.filter(figure=>figure.funderId===funder&&isOffer(figure)).map(figureOffer);
}
export function withOffers(row:Opportunity):Opportunity{
 const offers=listingOffers(row.programId??row.id);
 if(!offers.length)return row;
 const highs=offers.map(({type,high,countries})=>type==="cash"&&!countries?high:null);
 // An investor's usual first cheque isn't the most it can invest, so only grants and accelerator deals set the amount.
 const amount=(row.kind==="Grant"||row.kind==="Accelerator")&&!partial.has(row.id)&&!highs.includes(null)?Math.max(...highs.map(Number)):null;
 return {...row,amount:amount??row.amount,offers:[...offers]};
}
