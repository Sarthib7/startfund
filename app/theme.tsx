"use client";

import { useSyncExternalStore } from "react";

export type Theme="light"|"dark";
const key="theme",changed="startfund-theme";
const systemDark=()=>matchMedia("(prefers-color-scheme: dark)");

// The choice lives on <html>, where the script in the root layout puts it before the first paint.
const chosen=():Theme|null=>{
 const value=document.documentElement.dataset.theme;
 return value==="light"||value==="dark"?value:null;
};
function subscribe(notify:()=>void){
 const media=systemDark();
 const fromOtherTab=(event:StorageEvent)=>{if(event.key===key)apply(event.newValue==="light"||event.newValue==="dark"?event.newValue:null);};
 media.addEventListener("change",notify);
 window.addEventListener(changed,notify);
 window.addEventListener("storage",fromOtherTab);
 return ()=>{
  media.removeEventListener("change",notify);
  window.removeEventListener(changed,notify);
  window.removeEventListener("storage",fromOtherTab);
 };
}
function apply(theme:Theme|null){
 const root=document.documentElement;
 // Without this, hover transitions fade each control to its new color at a different speed.
 root.dataset.themeSwitch="";
 if(theme)root.dataset.theme=theme;
 else delete root.dataset.theme;
 void getComputedStyle(root).opacity;
 requestAnimationFrame(()=>{delete root.dataset.themeSwitch;});
 window.dispatchEvent(new Event(changed));
}
export function setTheme(theme:Theme|null){
 try{
  if(theme)localStorage.setItem(key,theme);
  else localStorage.removeItem(key);
 }catch{/* Private windows can refuse storage. The choice then lasts until the page closes. */}
 apply(theme);
}

const choices=[[null,"Same as my device"],["light","Light"],["dark","Dark"]] as const;
export function ThemeChoice(){
 // The server can't know the choice, so nothing is marked until the page is ready.
 const current=useSyncExternalStore<Theme|null|undefined>(subscribe,chosen,()=>undefined);
 return <div className="ws-switch ws-theme" role="group" aria-label="Color theme">{choices.map(([theme,label])=>
  <button type="button" key={label} aria-pressed={current===theme} onClick={()=>setTheme(theme)}>{label}</button>)}</div>;
}

export function ThemeToggle({defaultTheme}:{defaultTheme?:Theme}={}){
 const theme=useSyncExternalStore<Theme|null>(subscribe,()=>chosen()??defaultTheme??(systemDark().matches?"dark":"light"),()=>null);
 const dark=theme==="dark",label=dark?"Switch to light mode":"Switch to dark mode";
 return <button type="button" className="theme-toggle" aria-label={label} title={label} hidden={!theme} onClick={()=>setTheme(dark?"light":"dark")}>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
   {dark?<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></>:<path d="M20.5 14A9 9 0 0 1 10 3.5a9 9 0 1 0 10.5 10.5Z"/>}
  </svg>
 </button>;
}
