"use client";

import { useState } from "react";
import { fundingBrand } from "./funding-brands";

// Names always remain visible next to the decorative mark. Unknown identities
// and failed assets use a neutral directory icon, never an invented brand mark.
export function FundingLogo({id,url,size=40}:{id?:string;url?:string;size?:number}){
 const brand=fundingBrand({id,url});
 const [failed,setFailed]=useState<string>();
 const showLogo=brand&&failed!==brand.src;
 return <span className={`funding-logo${showLogo?"":" funding-logo-neutral"}`} style={{width:size,height:size}} aria-hidden="true">
  {showLogo?<img src={brand.src} alt="" width={size} height={size} loading="lazy" decoding="async" ref={image=>{
   // A cached failure can fire before React hydrates and attaches onError.
   if(image?.complete&&image.naturalWidth===0)setFailed(brand.src);
  }} onError={()=>setFailed(brand.src)}/>:<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M4 21V7l8-4 8 4v14M2 21h20M9 21v-5h6v5M8 9h1m6 0h1M8 12h1m6 0h1"/></svg>}
 </span>;
}
