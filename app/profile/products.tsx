"use client";
import {useRef,useState,useTransition} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {formatDate} from "../../lib/match-copy";
import {jsonHeaders,type ProductSummary} from "../../lib/product-keys";

export function Products({products,limit,plans}:{products:ProductSummary[];limit:string|null;plans:boolean}){
 const [asking,setAsking]=useState(""),[error,setError]=useState(""),[busy,start]=useTransition();
 const router=useRouter(),intro=useRef<HTMLParagraphElement>(null);
 const remove=(product:string)=>start(async()=>{
  setError("");
  try{
   const response=await fetch("/api/products",{method:"DELETE",headers:jsonHeaders(),body:JSON.stringify({product})});
   if(!response.ok)throw new Error((await response.json()).error);
   intro.current?.focus();
   start(()=>{setAsking("");router.refresh();});
  }catch(e){setError(e instanceof Error&&e.message&&!(e instanceof TypeError)?e.message:"That didn’t work. Try again.");}
 });
 return <>
  <p ref={intro} tabIndex={-1}>{products.length?"We keep the details and matches of each product, so you can switch without searching again.":"Add the startup, product or idea you want to monitor funding for."}</p>
  {products.length>0&&<ul className="ws-keys">{products.map(({key,name,updated})=><li key={key}><div><strong>{name}</strong><p className="meta">Checked {formatDate(updated)}</p></div>
   {asking===key?<div className="ws-key-ask"><p>This deletes the details and saved matches of {name}. Reports you shared stay online.</p>
     <button type="button" className="secondary" disabled={busy} onClick={()=>remove(key)}>{busy?"Removing…":"Remove"}</button><button type="button" className="ws-link" autoFocus disabled={busy} onClick={()=>setAsking("")}>Cancel</button></div>
    :<button type="button" className="ws-link" disabled={busy} aria-label={`Remove ${name}`} onClick={()=>{setError("");setAsking(key);}}>Remove</button>}</li>)}</ul>}
  {error&&<p className="error" role="alert">{error}</p>}
  {limit?<p>{limit} {plans&&<Link href="/pricing">See plans</Link>}</p>:<Link className="secondary" href={products.length?"/app?add=1":"/app"}>Add a product</Link>}
 </>;
}
