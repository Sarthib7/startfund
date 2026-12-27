"use client";
import { useEffect,useRef,useState,useTransition } from "react";
import Link from "next/link";
import { usePathname,useRouter } from "next/navigation";
import { formatDate } from "../lib/match-copy";
import { jsonHeaders,type ProductSummary } from "../lib/product-keys";

export function ProductSwitcher({products,current,limit,plans}:{products:ProductSummary[];current:string;limit:string|null;plans:boolean}){
 const [open,setOpen]=useState(false),[error,setError]=useState(""),[busy,start]=useTransition();
 const box=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 const router=useRouter(),path=usePathname(),close=()=>setOpen(false);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:Event)=>{if(!box.current?.contains(event.target as Node))setOpen(false);};
  const escape=(event:KeyboardEvent)=>{if(event.key==="Escape"){setOpen(false);button.current?.focus();}};
  document.addEventListener("pointerdown",outside);document.addEventListener("focusin",outside);document.addEventListener("keydown",escape);
  return ()=>{document.removeEventListener("pointerdown",outside);document.removeEventListener("focusin",outside);document.removeEventListener("keydown",escape);};
 },[open]);
 const choose=(product:string)=>start(async()=>{
  setError("");
  try{
   const response=await fetch("/api/products",{method:"POST",headers:jsonHeaders(),body:JSON.stringify({product})});
   if(!response.ok)throw new Error((await response.json()).error);
  }catch(e){setError(e instanceof Error&&e.message&&!(e instanceof TypeError)?e.message:"That didn’t work. Try again.");return;}
  setOpen(false);button.current?.focus();
  // Pages about one product show the new one in place. From anywhere else, its matches are the place to go.
  if(path==="/app"?new URLSearchParams(location.search).has("add"):path!=="/app/alerts")router.push("/app");
  router.refresh();
 });
 return <div className="ws-product" ref={box}>
  <button ref={button} type="button" className="ws-product-now" aria-expanded={open} aria-controls="product-menu" onClick={()=>{setError("");setOpen(!open);}}>
   <span><small>Product</small><strong>{products.find(({key})=>key===current)?.name}</strong></span>
   <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m8 9.5 4-4 4 4M8 14.5l4 4 4-4"/></svg>
  </button>
  {open&&<div className="ws-product-menu" id="product-menu">
   <ul aria-label="Your products" aria-busy={busy}>{products.map(({key,name,updated})=><li key={key}><button type="button" aria-current={key===current||undefined} disabled={busy} onClick={()=>choose(key)}><strong>{name}</strong><small>Checked {formatDate(updated)}</small></button></li>)}</ul>
   {error&&<p className="error" role="alert">{error}</p>}
   {limit?<p>{limit} {plans&&<Link href="/pricing" onClick={close}>See plans</Link>}</p>:<Link href="/app?add=1" onClick={close}>Add a product</Link>}
   <Link href="/app/profile#products" onClick={close}>Manage products</Link>
  </div>}
 </div>;
}
