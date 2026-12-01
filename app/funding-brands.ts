import sources from "../public/brand/funders/sources.json";

// Assets are copied from the icon declarations on each organization's official
// website. sources.json retains the original URLs for review and future updates.
export const fundingBrands = sources;
export type FundingBrand = (typeof sources)[keyof typeof sources];

export function fundingBrand({id,url}:{id?:string;url?:string}):FundingBrand|undefined {
 const brands=Object.values(fundingBrands);
 const identity=id?.replace(/^funder-/,"");
 const byId=brands.find(brand=>brand.ids.some(value=>value===identity));
 if(byId)return byId;
 if(!url)return undefined;
 try{
  const parsed=new URL(url);
  if(parsed.protocol!=="https:"||parsed.username||parsed.password)return undefined;
  const host=parsed.hostname.toLowerCase();
  return brands.find(brand=>brand.domains.some(domain=>host===domain||host.endsWith("."+domain)));
 }catch{return undefined;}
}
