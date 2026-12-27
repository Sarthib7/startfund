import {db} from "./database";

// What one company can get from one program or investor, as its own page states it. Amounts are in major units.
// low and high: a range, "up to" (low null), "from" (high null) or one exact amount (both the same).
// countries: where these terms apply, as ISO codes. Left out when they apply wherever the program is open.
export type Offer={type:"cash"|"credits";low:number|null;high:number|null;currency:string;countries?:string[];
 note?:string;quote:string;checked:string;url:string};

// Deals and first cheques we store for accelerators and investors, by funder id.
export async function funderOffers():Promise<Map<string,Offer[]>>{
 const rows=await (await db()).all("SELECT * FROM funder_facts WHERE kind IN ('standard_deal','first_cheque') AND place IS NULL AND amount_minor IS NOT NULL ORDER BY observation_seq");
 const offers=new Map<string,Offer[]>();
 for(const row of rows){
  const amount=Number(row.amount_minor)/100,max=row.amount_max_minor===null?null:Number(row.amount_max_minor)/100,id=String(row.funder_id);
  offers.set(id,[...(offers.get(id)??[]),{type:"cash",low:row.bound==="up_to"?null:amount,high:row.bound==="at_least"?null:max??amount,
   currency:String(row.currency),...(row.note?{note:String(row.note)}:{}),quote:String(row.quote),checked:String(row.checked),url:String(row.url)}]);
 }
 return offers;
}
