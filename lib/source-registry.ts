// Discovery sources as data. Adding a source is one entry in `sourceRegistry`;
// no per-source parser code changes. `lib/discovery-sources.ts` derives the
// crawler list from this registry and keeps the generic per-format fallback.
//
// `entry` names the crawl start path inside `origin`: the feed or sitemap URL
// for machine formats, the listing page for newsroom and directory formats.
// `path` filters detail links for the source's own article or programme pages.
// `policy` is declarative crawl policy for this source. The scheduler currently
// applies one shared budget, so these values describe intent, not enforcement.

export type SourceFormat="feed"|"sitemap"|"newsroom"|"directory";
export type SourceMarket="US"|"EU"|"DE"|"UK";
export type SourcePolicy={minDelayMs:number;requestBudget:number;maxLinks:number};
export type SourceDescriptor={
 name:string;
 origin:string;
 entry:string;
 format:SourceFormat;
 path:RegExp;
 market:SourceMarket;
 authoritative:boolean;
 rights:string;
 policy:SourcePolicy;
};

const standard={minDelayMs:1500,requestBudget:4,maxLinks:100} as const;

export const sourceRegistry:readonly SourceDescriptor[]=[
 {name:"Techstars newsroom discovery",origin:"https://www.techstars.com",entry:"/newsroom",market:"US",format:"newsroom",
  path:/^\/newsroom\/[a-z0-9-]*(?:accelerator|applications)[a-z0-9-]*\/?$/,authoritative:false,
  rights:"Official announcements; factual metadata and original links.",policy:standard},
 {name:"UKRI opportunity feed",origin:"https://www.ukri.org",entry:"/opportunity/feed/",market:"UK",format:"feed",
  path:/^\/opportunity\/[a-z0-9-]+\/?$/,authoritative:true,
  rights:"UKRI public opportunities; factual metadata with attribution.",policy:standard},
 {name:"EIT opportunity directory",origin:"https://www.eit.europa.eu",entry:"/our-activities/opportunities",market:"EU",format:"directory",
  path:/^\/our-activities\/opportunities\/[a-z0-9-]+\/?$/,authoritative:false,
  rights:"EIT public opportunities; factual metadata and source links.",policy:standard},
 {name:"German Accelerator sitemap",origin:"https://www.germanaccelerator.com",entry:"/sitemap.xml",market:"DE",format:"sitemap",
  path:/^\/our-programs\/(?:[a-z0-9-]+\/)?[a-z0-9-]+\/?$/,authoritative:false,
  rights:"Official program pages; factual metadata and source links.",policy:standard},
 // Verified 2026-12-02: GET returns 200; robots.txt is "User-agent: * / Allow: /" with no crawl delay.
 {name:"Innovate UK Business Connect opportunities",origin:"https://iuk-business-connect.org.uk",entry:"/opportunities/",market:"UK",format:"directory",
  path:/^\/opportunities\/[a-z0-9-]+\/$/,authoritative:true,
  rights:"Innovate UK Business Connect public opportunity pages; factual metadata and source links.",policy:standard},
 // Verified 2026-12-02: GET returns 200 RSS; robots.txt only disallows /wp-admin/.
 {name:"MassChallenge programme feed",origin:"https://masschallenge.org",entry:"/sitemap.rss",market:"US",format:"feed",
  path:/^\/(?:challenge|traction|resolve|innovate|accelerator|dual-use|north-texas|global-innovation|security-and-resiliency)[a-z0-9-]*\/$/,authoritative:false,
  rights:"MassChallenge public programme pages; factual metadata and source links.",policy:standard},
];
