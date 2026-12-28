import type { Metadata } from "next";
import type { ReactNode } from "react";
import { headers } from "next/headers";
import { Geist, JetBrains_Mono } from "next/font/google";
import "./style.css";
import "./landing.css";
import "./project-check-report.css";
import "./plans.css";
import "./track-record.css";
import "./legal.css";

const geist=Geist({subsets:["latin"],variable:"--font-geist"});
const jetbrainsMono=JetBrains_Mono({subsets:["latin"],variable:"--font-mono"});

export const metadata:Metadata={title:"Startfund — Funding radar",description:"A funding radar for your startup."};
// Runs before the first paint, so a saved theme never flashes the other one. See app/theme.tsx.
const applyTheme=`try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;

export default async function Layout({children}:{children:ReactNode}){
 const nonce=(await headers()).get("x-nonce")??undefined;
 return <html lang="en" className={`${geist.className} ${geist.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning><head><script nonce={nonce} dangerouslySetInnerHTML={{__html:applyTheme}}/></head><body>{children}</body></html>;
}
