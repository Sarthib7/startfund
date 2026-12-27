import {db} from "./database";
import {figureOffer} from "./published-figures";

// What one company can get from one program or investor, as its own page states it. Amounts are in major units.
// low and high: a range, "up to" (low null), "from" (high null) or one exact amount (both the same).
// needs: "investor" when only startups with an investor, venture funding or a partner's referral get this amount.
// countries: where these terms apply, as ISO codes. Left out when they apply wherever the program is open.
export type Offer={type:"cash"|"credits";low:number|null;high:number|null;currency:string;countries?:string[];
 needs?:"investor";note?:string;quote:string;checked:string;url:string};

// Deals and first cheques we store for accelerators and investors, by funder id. Terms for a place we can't name in
// country codes are left out, because nobody could tell which companies they are for.
export async function funderOffers():Promise<Map<string,Offer[]>>{
 const rows=await (await db()).all(`SELECT f.*,(SELECT json_group_array(country) FROM (SELECT country FROM funder_fact_countries WHERE record_id=f.record_id ORDER BY country)) AS countries
  FROM funder_facts f WHERE kind IN ('standard_deal','first_cheque') AND amount_minor IS NOT NULL
   AND (place IS NULL OR EXISTS (SELECT 1 FROM funder_fact_countries c WHERE c.record_id=f.record_id)) ORDER BY observation_seq`);
 const offers=new Map<string,Offer[]>(),major=(amount:unknown)=>amount===null?null:Number(amount)/100;
 for(const row of rows){
  const id=String(row.funder_id);
  offers.set(id,[...(offers.get(id)??[]),figureOffer({...row,amount:major(row.amount_minor),amountMax:major(row.amount_max_minor),
   countries:JSON.parse(String(row.countries))} as Parameters<typeof figureOffer>[0])]);
 }
 return offers;
}
