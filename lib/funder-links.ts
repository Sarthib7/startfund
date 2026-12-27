// Listings and funders come from separate lists with their own ids. Only pairs checked by hand are here: a listing
// that merely sounds like a funder gets no link.
const listings:Record<string,string>={yc:"yc",ts:"techstars",htgf:"htgf","climate-kic":"climate-kic",innoenergy:"innoenergy",pear:"pear",
 "fin-capital":"fin-capital","qed-investors":"qed","ribbit-capital":"ribbit",hcvc:"hcvc",lowercarbon:"lowercarbon","nsf-seed":"nsf-sbir"};
export const listingFunder=(listing:string)=>Object.hasOwn(listings,listing)?listings[listing]:null;
export const funderHref=(id:string)=>`/catalog/funders/${encodeURIComponent(id)}`;
export function listingFunderHref({id,programId}:{id:string;programId?:string}){
 const funder=listingFunder(programId??id);
 return funder&&funderHref(funder);
}
