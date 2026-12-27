// Figures an accelerator or investor states about itself, read by hand on its own site or in its own press release.
// - quote: the exact words on the page on the day of `checked`. asOf: the date the page gives for the figure, or null.
// - One entry per fact. Never work out a figure from others, such as a deal times a number of companies.
// - countries: the ISO codes for `place`. Only offers with countries, or without a place, can be matched to a company.
// - A figure that is gone from the page is deleted here; the next run then drops it from funder_facts.
import type {Offer} from "./offers";

export type FigureKind="standard_deal"|"first_cheque"|"companies_backed"|"companies_supported"|"assets"|"invested"|"prizes";
export type FigureBound="exact"|"at_least"|"up_to"|"about";
export type PublishedFigure={funderId:string;kind:FigureKind;amount?:number;amountMax?:number;currency?:string;count?:number;bound?:FigureBound;
 /** Where the terms apply, when they differ by country. */
 place?:string;countries?:string[];note?:string;quote:string;asOf:string|null;checked:string;url:string};

const checked="2026-12-27";
const deal=(funderId:string,amount:number,currency:string,quote:string,url:string,more:Partial<PublishedFigure>={}):PublishedFigure=>
 ({funderId,kind:"standard_deal",amount,currency,quote,asOf:null,checked,url,...more});
const cheque=(...args:Parameters<typeof deal>):PublishedFigure=>({...deal(...args),kind:"first_cheque"});
const assets=(funderId:string,amount:number,currency:string,bound:FigureBound,quote:string,url:string,asOf:string|null=null):PublishedFigure=>
 ({funderId,kind:"assets",amount,currency,bound,quote,asOf,checked,url});
const companies=(funderId:string,count:number,quote:string,url:string,more:Partial<PublishedFigure>={}):PublishedFigure=>
 ({funderId,kind:"companies_backed",count,bound:"at_least",quote,asOf:null,checked,url,...more});

export const publishedFigures:readonly PublishedFigure[]=[
 deal("yc",500_000,"USD","we invest $500,000. $125,000 of our investment converts into a fixed 7%, and the other $375,000 is invested on an uncapped MFN SAFE.",
  "https://www.ycombinator.com/deal",{note:"$125,000 for 7% of your company. The other $375,000 turns into shares when you next raise money."}),
 companies("yc",6000,"Since 2005, we’ve funded over 6,000 startups","https://www.ycombinator.com/press",{note:"Since 2005."}),
 deal("techstars",220_000,"USD","Techstars invests $220,000* in companies accepted into its accelerator programs.",
  "https://www.techstars.com/newsroom/investment-terms",{note:"$20,000 for 5% of your company. The other $200,000 turns into shares when you next raise money. Programs in Asia-Pacific give $120,000."}),
 deal("techstars",120_000,"USD","Techstars invests $220K in every company accepted into an accelerator program ($120K in Asia-Pacific programs), in exchange for equity.",
  "https://www.techstars.com/faq",{place:"Asia-Pacific programs"}),
 companies("techstars",5381,"Techstars has invested in more than 5,381 companies","https://www.techstars.com/faq"),
 deal("antler",500_000,"USD","Our initial commitment ranges from $500K-$1M.","https://us.antler.co/",{amountMax:1_000_000,place:"United States",countries:["US"]}),
 deal("antler",210_000,"GBP","£210k at inception (£125k for 8.5% equity + £85k convertible note, plus a £40k program fee).","https://uk.antler.co/",
  {place:"United Kingdom",countries:["GB"],note:"£125,000 for 8.5% of your company and £85,000 as a loan that can turn into shares. The page also lists a £40,000 program fee."}),
 deal("antler",500_000,"EUR","When we decide to invest, we commit €500K at inception.","https://eu.antler.co/",{place:"Continental Europe",countries:["AT","BE","BG","CH","CZ","DE","EE","ES","FR","GR","HR","HU","IT","LT","LU","LV","NL","PL","PT","RO","SI","SK"]}),
 deal("antler",500_000,"EUR","€500K is our standard deal — €200K upfront plus up to €300K follow-on in your next round.","https://nordics.antler.co/",
  {bound:"up_to",place:"Nordic countries",countries:["DK","FI","NO","SE"],note:"€200,000 when they invest. Up to €300,000 more in your next round."}),
 deal("antler",40_000_000,"INR","Our standard deal is up to ~$425K (~INR 4 crores) per company for 11% equity.","https://india.antler.co/",
  {bound:"up_to",place:"India",countries:["IN"],note:"For 11% of your company."}),
 deal("antler",400_000,"USD","Up to $400K at inception","https://asia.antler.co/",{bound:"up_to",place:"Asia",countries:["JP","KR","SG"]}),
 deal("antler",180_000,"USD","We offer successful teams an initial investment of $180,000 via a SAFE agreement for 11% equity in your new company.","https://menap.antler.co/",
  {place:"Middle East, North Africa and Pakistan",countries:["AE","SA"],note:"For 11% of your company."}),
 deal("antler",2_000_000,"BRL","Our standard investment package totals R$2 million.","https://br.antler.co/",{place:"Brazil",countries:["BR"]}),
 companies("antler",1800,"1,800+ companies across six continents","https://www.antler.co/portfolio"),
 deal("500-global",50_000,"USD","Companies accepted into the 500 Fellowship can receive up to $50K right away with the potential for up to $1M more as you progress.",
  "https://500.co/founders/flagship",{bound:"up_to",note:"This is the first payment in the 500 Fellowship. Up to $1 million more can follow as you progress."}),
 deal("500-global",100_000,"USD","Companies accepted to the program are offered a $100,000 investment, subject to final terms and diligence.",
  "https://500.co/founders/eurasia/accelerator",{place:"Eurasia",note:"In its accelerator in Georgia.",
   countries:["AL","AM","AZ","BA","BG","CY","CZ","EE","GE","GR","HR","HU","KG","KZ","LT","LV","MD","ME","MK","PL","RO","RS","SI","SK","TJ","TM","UA","UZ","XK"]}),
 companies("500-global",3000,"3,000+ startups backed","https://500.co/"),
 assets("500-global",2_000_000_000,"USD","exact","$2.0B in AUM","https://500.co/","2025-12-31"),
 deal("entrepreneur-first",250_000,"USD","Up to $250K investment once you form a company","https://www.joinef.com/",{bound:"up_to",note:"Paid once you have formed a company."}),
 deal("sosv",500_000,"USD","Each year, SOSV makes about 60 pre-seed investments of up to $500k each","https://sosv.com/",{bound:"up_to",note:"For a first, very early investment."}),
 companies("sosv",800,"800+ Portfolio Companies","https://sosv.com/"),
 assets("sosv",1_500_000_000,"USD","exact","As of 2026, SOSV has $1.5B in assets under management","https://sosv.com/about/","2026"),
 // Plug and Play says it has no standard deal, so there is none here.
 companies("plug-and-play",2500,"2,500+ startups in our portfolio","https://www.plugandplaytechcenter.com/venture-capital"),
 cheque("alchemist",60_000,"USD","Our check size ranges from $60,000 to $1 million, depending on the company and the program.","https://www.alchemist.vc/faq",{amountMax:1_000_000}),
 companies("station-f",1000,"over 1,000 startups call STATION F home each year","https://stationf.co/about",
  {kind:"companies_supported",note:"Startups that work on its campus each year. That doesn’t mean it invested in them."}),
 companies("climate-kic",5000,"we have helped over 5,000 teams perfect their business models","https://www.climate-kic.org/open-call/start-ups-applications-for-climatelaunchpad-2026/",
  {kind:"companies_supported",note:"Teams in its ClimateLaunchpad program. That is training, not an investment."}),
 companies("innoenergy",540,"540+ Companies supported since 2010","https://innoenergy.com/",{kind:"companies_supported",note:"Since 2010."}),
 companies("innoenergy",145,"145+ Active portfolio companies","https://innoenergy.com/",{note:"Companies in its portfolio today."}),
 deal("miracleplus",300_000,"USD","MiraclePlus invests US$300,000 (or the RMB equivalent) in each selected team for 7% equity.","https://www.miracleplus.com/en/faq",{note:"For 7% of your company."}),
 companies("miracleplus",630,"As of 2026, MiraclePlus has funded and accelerated more than 630 startups","https://www.miracleplus.com/en/faq",{asOf:"2026"}),
 deal("startup-wise-guys",100_000,"EUR","100K€ Initial ticket in our Flagship programs","https://startupwiseguys.com/",{note:"The first investment in its Flagship programs."}),
 companies("startup-wise-guys",450,"With an expanding portfolio of more than +450 startups","https://startupwiseguys.com/portfolio/"),
 {funderId:"masschallenge",kind:"prizes",amount:19_000_000,currency:"USD",bound:"at_least",quote:"awarded over $19M in equity-free cash and prizes",asOf:"2025-04-15",checked,
  note:"All prizes since 2009. Winners don’t give up any part of their company.",
  url:"https://www.prnewswire.com/news-releases/governor-maura-healey-joins-innovation-leaders-at-masschallenges-annual-awards-event-resolve-25-302429404.html"},
 companies("masschallenge",5000,"Since 2009, MassChallenge has supported more than 5,000 startups",
  "https://www.prnewswire.com/news-releases/masschallenge-and-mckinney-edc-bring-nato-diana-programming-to-north-texas-catalyzing-the-regions-defense-innovation-economy-302954154.html",
  {kind:"companies_supported",asOf:"2026-12-01",note:"Since 2009. Supported doesn’t mean it invested in them."}),

 assets("a16z",100_000_000_000,"USD","at_least","over $100B+ under management across multiple funds","https://a16z.com/about/"),
 cheque("accel",2_000_000,"USD","We invest up to $1M- $2M in startups in the form of equity or a convertible note.","https://atoms.accel.com/faqs",
  {bound:"up_to",place:"India",countries:["IN"],note:"In its Atoms program for Indian and Indian-origin founders."}),
 assets("lightspeed",65_000_000_000,"USD","at_least","more than $65B in assets under management","https://www.lsvp.com/about"),
 assets("bessemer",20_000_000_000,"USD","exact","$20B AUM","https://www.bvp.com/about"),
 assets("insight",90_000_000_000,"USD","at_least","As of December 31, 2025, the firm has over $90B in regulatory assets under management.","https://www.insightpartners.com/about-us/","2025-12-31"),
 companies("insight",900,"Insight Partners has invested in more than 900 companies worldwide","https://www.insightpartners.com/about-us/"),
 cheque("pear",500_000,"USD","We invest between $500K and $2M, depending on your stage and capital needs.","https://pear.vc/pearx/",{amountMax:2_000_000,note:"In its PearX program. It aims for 7% of most companies."}),
 {funderId:"qed",kind:"invested",amount:2_400_000_000,currency:"USD",quote:"$2.4 Billion invested",asOf:null,checked,url:"https://www.qedinvestors.com/"},
 companies("qed",250,"250+ Portfolio Companies","https://www.qedinvestors.com/"),
 cheque("qed",3_000_000,"USD","typical initial checks are in the $3-10 million","https://www.qedinvestors.com/",{amountMax:10_000_000}),
 assets("qed",4_400_000_000,"USD","exact","$4.4 Billion Under Management","https://www.qedinvestors.com/"),
 assets("northzone",3_100_000_000,"USD","at_least","$3.1B+ Assets under management","https://www.northzone.com/"),
 assets("earlybird",2_500_000_000,"EUR","exact","€2.5B Assets under management","https://earlybird.com/"),
 cheque("earlybird",12_000_000,"EUR","Initial ticket sizes up to €12m","https://earlybird.com/",{bound:"up_to"}),
 cheque("speedinvest",250_000,"EUR","Early Inception to Seed €250K - €5M","https://www.speedinvest.com/how-we-work",{amountMax:5_000_000,note:"For very early and seed companies."}),
 cheque("hv-capital",500_000,"EUR","HV leads Seed and Series A rounds with investments from €500K to €10M","https://www.hvcapital.com/approach",{amountMax:10_000_000,note:"For seed and Series A companies."}),
 cheque("cavalry",500_000,"EUR","Initial investment between 500k and 4m EUR with some flexibility","https://www.cavalry.vc/",{amountMax:4_000_000}),
 cheque("btov",250_000,"EUR","We invest in companies in the Pre-Seed, Seed, and Series A financing rounds with tickets from EUR 250’000 to EUR 5’000’000.",
  "https://www.b2venture.vc/",{amountMax:5_000_000}),
 cheque("eqt-ventures",2_000_000,"EUR","Investment range 2-30M EUR","https://eqtventures.com/",{amountMax:30_000_000}),
 cheque("partech",300_000,"EUR","Initial checks from €300k to €3m, as a lead or syndicate investor","https://partechpartners.com/funds",{amountMax:3_000_000,note:"From its seed fund. Its other funds start higher."}),
 cheque("octopus-ventures",100_000,"GBP","The standard investment amount at this stage is £100k.","https://octopusventures.com/about/faq/",{note:"For very early companies. Later rounds usually start at £1 million."}),
 cheque("cherry-ventures",2_000_000,"EUR","Typically, we invest between €2 million and €15 million.","https://www.cherry.vc/about",{amountMax:15_000_000}),
 cheque("htgf",800_000,"EUR","The sweet spot of our initial investments in pre-seed and seed is €800,000+.","https://www.htgf.de/en/venture-capital-investor-2/",{bound:"at_least"}),
 assets("lakestar",6_000_000_000,"USD","at_least","It has over $6 billion in assets under management","https://www.lakestar.com/"),
 cheque("point-nine",1_000_000,"USD","We invest $1-10 million per company","https://www.pointnine.com/",{amountMax:10_000_000}),
 cheque("hoxton",250_000,"USD","We lead pre-seed and seed rounds, from $250K inception checks to $10M.","https://hoxtonventures.com/",{amountMax:10_000_000}),
 cheque("seedcamp",350_000,"USD","Our first cheque is usually between $350K-$1.25M.","https://seedcamp.com/faqs/",{amountMax:1_250_000}),
 assets("notion-capital",2_000_000_000,"USD","exact","$2bn AUM","https://www.notioncapital.com/"),
 companies("notion-capital",200,"200+ Companies invested in","https://www.notioncapital.com/"),
 assets("linear-capital",2_000_000_000,"USD","at_least","We currently manage 10 funds with AUM of more than $2 billion.","https://www.linear.vc/"),
 cheque("linear-capital",1_000_000,"USD","a standard commitment ranging from $1 million to $10 million per project","https://www.linear.vc/",{amountMax:10_000_000}),
 assets("notable-capital",5_000_000_000,"USD","exact","With $5 billion assets under management","https://www.notablecap.com/"),
 companies("source-code",300,"We have invested in more than 300 companies","https://sourcecodecap.com/en/"),
 cheque("beyond-ventures",100_000,"USD","Mainly venture capital financing from US$100k to US$5m","https://www.beyondventures.hk/index.php/index/investment.html",{amountMax:5_000_000}),
];

type Terms={[key in "amount"|"amountMax"|"bound"|"currency"|"note"]?:PublishedFigure[key]|null}&Pick<PublishedFigure,"countries"|"quote"|"checked"|"url">;
export const figureOffer=({amount,amountMax,bound,currency,countries,note,quote,checked,url}:Terms):Offer=>
 ({type:"cash",low:bound==="up_to"?null:amount!,high:bound==="at_least"?null:amountMax??amount!,currency:currency!,
  ...(countries?.length?{countries}:{}),...(note?{note}:{}),quote,checked,url});
export const isOffer=({kind,place,countries}:PublishedFigure)=>(kind==="standard_deal"||kind==="first_cheque")&&(!place||Boolean(countries?.length));
