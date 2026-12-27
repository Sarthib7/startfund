import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Geist, JetBrains_Mono } from "next/font/google";
import "./style.css";
import "./landing.css";
import "./project-check-report.css";
import "./plans.css";
import "./track-record.css";

const geist=Geist({subsets:["latin"],variable:"--font-geist"});
const jetbrainsMono=JetBrains_Mono({subsets:["latin"],variable:"--font-mono"});

export const metadata:Metadata={title:"Startfund — Funding radar",description:"A funding radar for your startup."};
// Runs before the first paint, so a saved theme never flashes the other one. See app/theme.tsx.
const applyTheme=`try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default function Layout({children}:{children:ReactNode}){
 return <html lang="en" className={`${geist.className} ${geist.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:applyTheme}}/></head><body>{children}</body></html>;
}
