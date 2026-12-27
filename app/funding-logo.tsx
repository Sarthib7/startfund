import { fundingLogoView, monogramTile } from "./funding-brands";
import { FundingLogoTile } from "./funding-logo-tile";

// Resolve the logo here so server pages send only the chosen tile to the browser.
// `compact` is for list rows: a wide wordmark is unreadable in a 40px square, so
// those rows show its initials. The real logo stays wherever there is room.
export function FundingLogo({id,url,name,size=40,compact=false}:{id?:string;url?:string;name?:string;size?:number;compact?:boolean}){
 const found=fundingLogoView({id,url,name},size);
 const view=compact&&found.kind==="asset"&&found.width!==found.height?{kind:"monogram" as const,...monogramTile(found.label),label:found.label}:found;
 const asset=view.kind==="asset"?view:undefined;
 const fallback=view.kind==="monogram"?view:asset?monogramTile(asset.label):undefined;
 return <FundingLogoTile size={size} asset={asset} fallback={fallback}/>;
}
