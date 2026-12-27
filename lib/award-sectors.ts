// Maps the codes a public source gives an award to a few plain sector names. A code that names no industry
// (R&D "in the physical, engineering, and life sciences", NSF's one listing for all startups) is left out: unknown stays unclassified.
export type SectorCodes={naics?:string|null;psc?:string|null;listing?:string|null;fields?:string[][]|null};
// source: the source's own label is the sector name. rule: we derived the name from its code with a table below.
export type SectorTag={sector:string|null;tag_basis:"source"|"rule"|null};

// Industry codes on US contracts; the longest matching prefix wins.
const naics=new Map(Object.entries({
 "11":"Food and agriculture","311":"Food and agriculture","312":"Food and agriculture",
 "211":"Energy","2211":"Energy","324":"Energy","33591":"Energy","562":"Environment",
 "3254":"Health","334510":"Health","3391":"Health","62":"Health","541711":"Biotechnology","541714":"Biotechnology",
 "332":"Manufacturing","333":"Manufacturing","334":"Electronics","336":"Transport","3364":"Space and aviation","48":"Transport","49":"Transport",
 "5112":"Software","5132":"Software","518":"Software","5415":"Software",
}));
// Product or service codes on US contracts, used when the industry code says nothing.
const psc=new Map(Object.entries({
 AA:"Food and agriculture",AG:"Energy",AH:"Environment",AN:"Health",AR:"Space and aviation",AS:"Transport",
}));
// Assistance listings on US grants. They describe the funding programme, not the single award.
const listings=new Map(Object.entries({
 "47.070":"Software","81.086":"Energy","81.087":"Energy","81.089":"Energy","81.121":"Energy","81.122":"Energy","81.135":"Energy","93.":"Health",
}));
// EuroSciVoc fields of science on CORDIS project pages; the most specific label wins.
const fields=new Map(Object.entries({
 "medical and health sciences":"Health","medical engineering":"Health","industrial biotechnology":"Biotechnology","environmental biotechnology":"Biotechnology",
 "software":"Software","computer and information sciences":"Software","energy and fuels":"Energy","environmental engineering":"Environment",
 "agricultural sciences":"Food and agriculture","materials engineering":"Materials","nanotechnology":"Materials","electronic engineering":"Electronics",
 "vehicle engineering":"Transport","aerospace engineering":"Space and aviation",
}));

function byPrefix(table:Map<string,string>,code:string|null|undefined){
 for(let end=code?.length??0;end>0;end--){
  const sector=table.get(code!.slice(0,end));
  if(sector)return sector;
 }
}
export function awardSector(codes:SectorCodes):SectorTag{
 const sector=byPrefix(naics,codes.naics)??byPrefix(psc,codes.psc)??byPrefix(listings,codes.listing);
 if(sector)return {sector,tag_basis:"rule"};
 // A project can have several fields; the first one listed that we can name counts.
 for(const label of (codes.fields??[]).flatMap(path=>path.toReversed())){
  const sector=fields.get(label);
  if(sector)return {sector,tag_basis:label===sector.toLowerCase()?"source":"rule"};
 }
 return {sector:null,tag_basis:null};
}
