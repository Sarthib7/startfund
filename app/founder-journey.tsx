"use client";

import { useEffect, useRef, useState } from "react";
import { SkillCopy } from "./skill-copy";

const chapters = [
 { name:"Snow", sign:"Grants", title:"Start with a grant.", text:"Find programs that fund early research without taking equity." },
 { name:"Desert", sign:"Accelerators", title:"Find your next cohort.", text:"Compare accelerator deadlines and check which programs take equity." },
 { name:"Forest", sign:"Investors", title:"Meet the right investors.", text:"Look for funds that invest in your sector, region and stage." },
 { name:"Funding", sign:"Credits", title:"Save on startup costs.", text:"Ask your agent to list startup credits separately from cash grants." },
];

// The artwork uses an 800 × 128 coordinate system. Each chapter spans a quarter turn.
const stops = [38, 204, 416, 590, 670];
const leads = [94, 168, 259, 369, 453, 544, 610, 650];
const clamp = (n:number) => Math.min(1, Math.max(0, n));
const trail = (x:number) => 74 + Math.min(x, 200) * .15;

export function journeyFrame(progress:number) {
 const p = clamp(progress);
 const chapter = Math.min(3, Math.floor(p * 4));
 const fraction = clamp((p * 4 - chapter) / (chapter === 3 ? .76 : 1));
 const x = stops[chapter] + (stops[chapter+1] - stops[chapter]) * fraction;
 const collected = leads.filter(at => x >= at).length;
 const jump = Math.max(...leads.map(at => Math.max(0, 1 - ((x-at)/16)**2)));
 return {chapter, x, collected, skiing:x < 200, arrived:x === stops[4], jump,
  travel:(x - stops[0]) / (stops[4] - stops[0])};
}

type Frame = ReturnType<typeof journeyFrame>;

function Runner({x, skiing, jump, arrived}:Frame) {
 const stride = !skiing && !arrived && Math.floor(x / 5) % 2 === 0;
 return <g className="journey-traveler" transform={`translate(${x} ${trail(x)})`} fill="#252e38">
  <ellipse cx="0" cy="0" rx="10" ry="1.6" opacity=".18"/>
  <g transform={`translate(-16 ${-29 - jump * 11 - (stride ? 1 : 0)})`}>
   {skiing && <g transform="rotate(8 16 29)">
    <path d="M0 29h28v-2h3v3h-2v1H0zM2 26h23v1H2z"/>
    <path fill="#bc4b26" d="M0 28h28v1H0z"/>
    <path d="M21 19 3 28h3l16-8z"/>
   </g>}
   <path d={stride ? "M12 21h8v5h-3v2h4v2h-7v-4h-3z" : "M11 21h5v5h-3v3H7v-3h3zM16 21h5v5h3v3h-6v-3h-2z"}/>
   <g transform={skiing ? "rotate(11 16 22)" : undefined}>
      <path d="M11 15h10v5h2v3H10v-6h1z"/>
      <path fill="#196455" d="M13 16h7v4h-4v2h-4z"/>
      <path fill="#53ad88" d="M16 16h3v3h3v2h-5z"/>
      <path d="M6 13h7v2h1v8H5v-8h1z"/>
      <path fill="#ed692d" d="M7 14h5v8H6v-6h1z"/><path fill="#ffbc50" d="M7 15h5v2H7zM6 19h4v2H6z"/>
      <path d="M12 5h9v2h2v4h2v2h-3v3H12v-2h-2V7h2z"/>
      <path fill="#ffca88" d="M16 9h6v3h2v1h-3v2h-5v-2h-2v-2h2z"/>
      <path d="M19 10h2v2h-2z"/>
      <path fill="#ba3926" d="M10 8h14v2H10zM12 4h10v4H12zM9 15h12v2H9zM5 13h5v2H5zM2 14h4v2H2z"/>
      <path fill="#ff8734" d="M12 6h9v2h-9zM14 4h6v2h-6zM10 8h11v1H10zM14 15h7v1h-7z"/>
    {arrived && <path fill="#196455" d="M18 18h5v-3h2v-4h3v6h-2v3h-8z"/>}
   </g>
  </g>
  {x > 220 && !arrived && <g transform={`translate(-23 ${-24 + 2*Math.sin(x/8)})`}>
   <path fill="#183f41" d="M-4-5h8v2h2v6H4v2h-8V3h-2v-6h2Z"/><path fill="#a4ffdf" d="M-4-2h8v4h-8zM-1-7h2v2h-2z"/>
   <path d="M-1-1h1v2h-1zM2-1h1v2H2z"/>
  </g>}
 </g>;
}

function Coin() {
 return <g stroke="#8b4216" strokeWidth="1">
  <path fill="#ed901c" d="M-3-7h6v2h2v10H3v2h-6V5h-2V-5h2z"/>
  <path stroke="none" fill="#ffda37" d="M-3-5h6v10h-6z"/>
  <path stroke="#fff9b1" d="M-4 2v-6h2v-2h4M1-3v5"/>
  <path d="M0-3v6"/>
 </g>;
}

function Rewards({x, arrived}:Frame) {
 return <>
  {leads.map((at,i) => {
   const since = x-at;
   if (since > 22) return null;
   const rise = Math.max(0, since);
   return <g key={at} transform={`translate(${at} ${trail(at)-23-rise-2*Math.sin((x+at)/8)})`} opacity={1-rise/22}>
    {since >= 0 ? <g fill="#fff9b6">
     <path d="M-1-6h2v5h5v2H1v5h-2V1h-5v-2h5z"/>
     <path transform={`translate(${rise*.5} -6)`} d="M0 0h2v2H0z"/>
     <path transform={`translate(${-rise*.5} 4)`} d="M0 0h3v2H0z"/>
    </g> : i%2 === 0 ? <g transform={`scale(${.3+.7*Math.abs(Math.cos(since/9))} 1)`}><Coin/></g> :
     <g stroke="#733821" strokeWidth="1"><path fill="#fff6cc" d="M-8-5H8V6H-8z"/><path d="m-8-5 8 6 8-6" fill="none"/><path fill="#e95b29" d="M-2-1h4v3h-4z"/></g>}
   </g>;
  })}
  <g transform="translate(695 103)" stroke="#542e23" strokeWidth="1.5">
   <path fill="#a24d24" d="M-11-11h22V0h-22z"/>
   <path fill="#ffbe2f" d="M-11-11h3V0h-3zM8-11h3V0H8z"/>
   <path transform={arrived ? "translate(0 -6)" : undefined} fill="#e98225" d="M-11-11v-4h2v-2H9v2h2v4z"/>
   <path fill="#ffed72" d="M-2-12h4v5h-4z"/>
   {arrived && <g className="trail-prize">
    <path stroke="none" fill="#fff39d" d="M-10-12h20v-3h-4v-2H-6v2h-4z"/>
    {[-2,-1,0,1,2].map(i => <g key={i} transform={`translate(${i*10} ${-48+i*i*4}) scale(.75)`}><Coin/></g>)}
    <path stroke="#fff6ac" d="M-20-44h6m-3-3v6M14-46h6m-3-3v6M-6-34h6m-3-3v6M8-28h4m-2-2v4"/>
   </g>}
  </g>
 </>;
}

function Scenery({x,travel}:Frame) {
 return <>
  <defs>
   <pattern id="journey-snow" width="32" height="25" patternUnits="userSpaceOnUse" patternTransform={`translate(${-x/9} ${x/3})`}>
    <path fill="#fff" d="M5 2h2v2H5zM16 13h1v1h-1zM28 9h2v2h-2zM10 21h1v1h-1z"/>
   </pattern>
   <pattern id="journey-water" width="13" height="19" patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${x*.6})`}>
    <path fill="#d3fcf9" d="M1 4h2v8H1zM7 0h2v4H7zM10 8h1v5h-1z"/>
   </pattern>
  </defs>
  <path fill="url(#journey-snow)" d="M0 0h202v98L0 68z"/>
  <path fill="#94d8de" d="M490 66h12v22h4v3h12v3h-36v-4h7z"/>
  <path fill="url(#journey-water)" d="M490 66h12v23h-12z"/>
  <path fill="#e6fffb" d="M486 90h3v-3h6v2h6v-2h4v3h4v1h-23z"/>
  <g transform={`translate(${travel*145} 0)`} fill="#fff8dc" opacity=".8">
   {[30,190,332,482,620].map((at,i) => <path key={at} transform={`translate(${at} ${i%2 ? 13 : 21})`} d="M0 0v-2h6v-3h6v-3h12v4h6v2h7v2zM30 2h14v1H30z"/>)}
  </g>
  <g fill="#49545a" transform={`translate(${-travel*100} ${Math.round(Math.sin(x/14)*3)})`}>
   {[88,105,365,580,601,711].map(at => <path key={at} transform={`translate(${at} ${12+at%14})`} d={Math.sin(x/5+at)>0 ? "M-5-2h3v2h4v-2h3v2H3v2h-6V0h-2z" : "M-5 1h2v-2h6v2h2v1H2V0h-4v2h-3z"}/>)}
  </g>
  {chapters.map(({sign}, i) => {
   const at = [129,307,516,626][i];
   const w = 15 + sign.length*4;
   return <g key={sign} transform={`translate(${at} ${trail(at)-55})`}>
    <path fill="#563929" d="M-2 5h4v44h-4z"/><path fill="#b47242" d="M-1 5h2v44h-2z"/>
    <path fill="#63402a" stroke="#392b21" d={`M${-w/2} -6h${w}l6 6-6 6h${-w}z`}/>
    <path stroke="#cc9155" d={`M${1-w/2} -5h${w-1}l5 5`}/>
    <text y="2" fontFamily="monospace" fontWeight="bold" fontSize="6.5" fill="#fff7ce" textAnchor="middle">{sign.toUpperCase()}</text>
   </g>;
  })}
  {Array.from({length:18},(_,i) => {
   const at = 430+(i*47)%174;
   return <circle key={at} cx={at+Math.sin(x/9+i)*3} cy={80-(i*19)%46+Math.sin(x/13+i)*4} r="1" fill="#fff69a" opacity={.55+.45*Math.sin(i+x/5)}/>;
  })}
  {x<410 && <g fill={x<200 ? "white" : "#ffdea0"}>
   {[0,1,2,3,4].map(i => {
    const d = (x+i*5)%24;
    return <rect key={i} x={x-9-d} y={trail(x)-3-d*.35} width="3" height="2" opacity={1-d/24}/>;
   })}
  </g>}
 </>;
}

export function FounderJourney({guideUrl}:{guideUrl:string}) {
 const root = useRef<HTMLElement>(null);
 const stage = useRef<HTMLDivElement>(null);
 const [progress,setProgress] = useState<number | null>(null);

 // Use normal page scrolling. With JS off or reduced motion there is no extra scroll distance.
 useEffect(() => {
  const section = root.current!, pin = stage.current!;
  const media = matchMedia("(prefers-reduced-motion: no-preference) and (min-height: 500px) and (max-aspect-ratio: 3/1)");
  let request = 0;
  function measure() {
   request = 0;
   if (!media.matches) return;
   const range = section.offsetHeight - pin.offsetHeight;
   setProgress(range > 0 ? clamp(-section.getBoundingClientRect().top / range) : 0);
  }
  function schedule() { if (!request) request = requestAnimationFrame(measure); }
  function toggle() {
   if (media.matches) {
    section.dataset.animated = "";
    window.addEventListener("scroll",schedule,{passive:true});
    measure();
   } else {
    delete section.dataset.animated;
    window.removeEventListener("scroll",schedule);
    setProgress(null);
   }
  }
  const observer = new ResizeObserver(schedule);
  observer.observe(section);
  observer.observe(pin);
  media.addEventListener("change",toggle);
  toggle();
  return () => {
   observer.disconnect();
   media.removeEventListener("change",toggle);
   window.removeEventListener("scroll",schedule);
   cancelAnimationFrame(request);
  };
 },[]);

 function goTo(index:number) {
  const section = root.current!, pin = stage.current!;
  const distance = section.offsetHeight-pin.offsetHeight;
  const top = window.scrollY + section.getBoundingClientRect().top;
  window.scrollTo(0, Math.ceil(top + distance * (index === 3 ? 1 : index / 4)));
 }
 const frame = journeyFrame(progress ?? 1);
 const chapter = frame.arrived ? {title:"Start your own search.", text:"Give your agent this command to fetch the setup guide."} : chapters[frame.chapter];
 return <section className="founder-journey" id="journey" ref={root} aria-label="The founder’s journey">
  <div ref={stage} className="trail-stage">
   <div className="trail-controls">
    <div role="group" aria-label="Journey chapters">
     {chapters.map(({name},i) => <button type="button" key={name} aria-pressed={frame.chapter===i} onClick={()=>goTo(i)}>
      <span>0{i+1}</span>{name}
     </button>)}
    </div>
    <a href="#examples">Skip to examples ↓</a>
   </div>
   <div className="trail-window" aria-hidden="true">
    <div className="journey-world" style={{transform:`translateX(calc((100cqw - 97.5%) * ${frame.travel}))`}}>
     <img src="/brand/founder-journey.svg" width="800" height="128" alt=""/>
     <svg className="trail-overlay" viewBox="0 0 800 128" shapeRendering="crispEdges">
      <Scenery {...frame}/>
      <Rewards {...frame}/>
      <Runner {...frame}/>
     </svg>
    </div>
    <div className="trail-score"><svg viewBox="-7 -8 14 16" width="18" height="21"><Coin/></svg>{frame.collected} / {leads.length} finds</div>
    <div className="trail-progress" style={{transform:`scaleX(${progress ?? 1})`}}/>
   </div>
   <div className="trail-caption">
    <div><h2>{chapter.title}</h2><p>{chapter.text}</p></div>
    {frame.arrived ? <div className="server-url"><code>curl -fsS {guideUrl}</code><SkillCopy label="Copy setup command" value={`curl -fsS ${guideUrl}`} iconOnly/></div> :
     <span className="landing-label">Scroll to travel ↓</span>}
   </div>
  </div>
 </section>;
}
