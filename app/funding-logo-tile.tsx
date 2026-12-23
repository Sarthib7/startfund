"use client";

import { useState, type CSSProperties } from "react";
import type { FundingLogoView } from "./funding-brands";

type TileProps = {
 size: number;
 asset?: Extract<FundingLogoView, {kind: "asset"}>;
 fallback?: {initials: string; hue: number};
};

export function FundingLogoTile({size,asset: selected,fallback}: TileProps){
 const [failed,setFailed]=useState<string>();
 const asset=selected?.src===failed?undefined:selected;
 const monogram=asset?undefined:fallback;
 const tier=asset?"asset":monogram?"monogram":"neutral";
 const classes=`funding-logo funding-logo-${tier}${asset&&asset.width!==asset.height?" funding-logo-wordmark":""}`;
 const style={"--funding-logo-size":`${size}px`,...(monogram?{"--funding-logo-hue":String(monogram.hue)}:{})} as CSSProperties;
 // The organization name always renders beside the tile, so the tile stays
 // decorative and must not announce the name a second time.
 return <span className={classes} style={style} aria-hidden="true">
  {asset?<img src={asset.src} alt="" aria-hidden="true" loading="lazy" decoding="async" style={{width:`${asset.scale*100}%`,height:`${asset.scale*100}%`}} ref={image=>{
   // A cached failure can fire before React hydrates and attaches onError.
   if(image?.complete&&image.naturalWidth===0)setFailed(asset.src);
  }} onError={()=>setFailed(asset.src)}/>
  :monogram?<span className="funding-logo-inner" aria-hidden="true">{monogram.initials}</span>
  :<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M4 21V7l8-4 8 4v14M2 21h20M9 21v-5h6v5M8 9h1m6 0h1M8 12h1m6 0h1"/></svg>}
 </span>;
}
