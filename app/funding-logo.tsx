import { fundingLogoView, monogramTile } from "./funding-brands";
import { FundingLogoTile } from "./funding-logo-tile";

// Resolve the logo here so server pages send only the chosen tile to the browser.
export function FundingLogo({id,url,name,size=40}:{id?:string;url?:string;name?:string;size?:number}){
 const view=fundingLogoView({id,url,name},size);
 const asset=view.kind==="asset"?view:undefined;
 const fallback=view.kind==="monogram"?view:asset?monogramTile(asset.label):undefined;
 return <FundingLogoTile size={size} asset={asset} fallback={fallback}/>;
}
