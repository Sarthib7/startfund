"use client";

import { memo, useEffect, useState } from "react";

// Distances from the founder to the top and bottom of the camera, in art pixels.
const chapters = [
 {name:"Idea", team:1, width:226, top:84, bottom:64},
 {name:"Team", team:3, width:282, top:88, bottom:106},
 {name:"MVP", team:5, width:332, top:100, bottom:140},
 {name:"Funding", team:7, width:392, top:114, bottom:180},
 {name:"Office", team:13, width:464, top:148, bottom:210},
 {name:"Growth", team:19, width:524, top:230, bottom:210},
];
const clamp = (n:number) => Math.min(1, Math.max(0, n));

// Finish when the first part of the reference is visible. Opening its disclosures
// must not change the size of the office above it.
export function officeProgress(scrollY:number, referenceTop:number, viewport:number) {
 const end = referenceTop - viewport + Math.min(350, viewport / 2);
 return clamp(scrollY / Math.max(1,end));
}

export function journeyFrame(progress:number) {
 const step = clamp(progress) * (chapters.length - 1);
 const from = chapters[Math.floor(step)], to = chapters[Math.ceil(step)];
 const mix = (a:number, b:number) => a + (b-a)*(step % 1);
 const chapter = Math.round(step);
 const top = mix(from.top,to.top);
 const bottom = mix(from.bottom,to.bottom);
 const terrace = clamp(step - 4);
 return {...chapters[chapter], chapter, funded:chapter >= 3, terrace, top, bottom,
  width:mix(from.width,to.width), height:top + bottom};
}

type Frame = ReturnType<typeof journeyFrame>;

export function ThemeToggle() {
 const [systemDark,setSystemDark] = useState<boolean | null>(null);
 const [choice,setChoice] = useState<boolean | null>(null);
 useEffect(() => {
  const media = matchMedia("(prefers-color-scheme: dark)");
  const sync = () => setSystemDark(media.matches);
  sync();
  media.addEventListener("change",sync);
  return () => media.removeEventListener("change",sync);
 },[]);
 if (systemDark === null) return null;
 const dark = choice ?? systemDark;
 const label = dark ? "Switch to light mode" : "Switch to dark mode";
 return <button type="button" className="theme-toggle" data-theme={dark ? "dark" : "light"}
  aria-label={label} title={label} onClick={()=>setChoice(!dark)}>
  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
   {dark ? <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/></> : <path d="M20.5 14A9 9 0 0 1 10 3.5a9 9 0 1 0 10.5 10.5Z"/>}
  </svg>
 </button>;
}

export function FounderJourney() {
 const [progress,setProgress] = useState<number | null>(null);

 // Read the normal page scroll. The illustration never sets the scroll distance.
 useEffect(() => {
  const reference = document.getElementById("tools");
  if (!reference) return;
  const media = matchMedia("(prefers-reduced-motion: no-preference)");
  let request = 0;
  const measure = () => {
   request = 0;
   if (!media.matches) {
    setProgress(null);
    return;
   }
   const y = window.scrollY;
   setProgress(officeProgress(y,y + reference.getBoundingClientRect().top,window.innerHeight));
  };
  function schedule() { if (!request) request = requestAnimationFrame(measure); }
  const observer = new ResizeObserver(schedule);
  observer.observe(document.body);
  media.addEventListener("change",schedule);
  window.addEventListener("scroll",schedule,{passive:true});
  window.addEventListener("resize",schedule);
  measure();
  return () => {
   observer.disconnect();
   media.removeEventListener("change",schedule);
   window.removeEventListener("scroll",schedule);
   window.removeEventListener("resize",schedule);
   cancelAnimationFrame(request);
  };
 },[]);

 const frame = journeyFrame(progress ?? 0);
 return <div className="founder-journey" data-animated={progress !== null || undefined}>
  <div className="office-art">
   <Office {...frame}/>
  </div>
 </div>;
}

// Shared pixel props. All furniture is drawn from its floor contact point.
const Furniture = memo(function Furniture() {
 return <defs>
  <pattern id="oak" width="60" height="16" patternUnits="userSpaceOnUse">
   <path fill="var(--oak)" d="M0 0h60v16H0z"/>
   <path fill="#fff5b5" opacity=".2" d="M0 0h39v8H0zM19 8h41v8H19z"/>
   <path fill="#783c29" opacity=".32" d="M0 0h60v1H0zM0 8h60v1H0zM39 1h1v7h-1zM18 9h1v7h-1zM9 5h9v1H9zM43 12h6v1h-6z"/>
   <path fill="#fff3be" opacity=".45" d="M1 1h36v1H1zM20 9h38v1H20zM27 5h8v1h-8zM4 12h7v1H4z"/>
  </pattern>
  <pattern id="lawn" width="28" height="19" patternUnits="userSpaceOnUse">
   <path fill="var(--grass)" d="M0 0h28v19H0z"/>
   <path fill="#b1d873" d="M4 5h2v2H4zM6 3h2v2H6zM18 12h3v2h-3z"/>
   <path fill="#38714a" d="M14 4h4v2h-4zM2 16h2v2H2zM23 10h2v2h-2z"/>
  </pattern>
  <pattern id="tiles" width="20" height="20" patternUnits="userSpaceOnUse">
   <path fill="#81a99a" d="M0 0h20v20H0z"/><path fill="#e7e1bc" d="M0 0h10v10H0zM10 10h10v10H10z"/>
  </pattern>
  <radialGradient id="lamplight">
   <stop stopColor="var(--lamp-light)"/><stop offset="1" stopColor="#ffac39" stopOpacity="0"/>
  </radialGradient>
  <radialGradient id="display-light">
   <stop stopColor="var(--screen-light)"/><stop offset="1" stopColor="#89ffe2" stopOpacity="0"/>
  </radialGradient>
  <g id="ficus">
   <ellipse rx="12" ry="4" fill="#673846" opacity=".35"/>
   <path fill="#5e3a39" d="M-8-12H8v7H6v6H-6v-6h-2zM-1-13v-17h2v17z"/>
   <path fill="#dc6545" d="M-5-9H5v8H-5zM-7-11H7v3H-7z"/><path fill="#ffbb72" d="M-7-11H7v2H-7zM-5-8h3v5h-3z"/>
   <path fill="#175248" d="M-3-13v-3h-7v-4h-3v-7h7v3h4v-9h3v-4h5v10h6v-3h3v8h-3v4H6v5z"/>
   <path fill="#39875b" d="M-2-14v-6h-8v-3h-3v-5h6v3h5v-6h4v-6h3v11H2v7h2v-5h6v-4h5v4h-4v4H7v3H3v3z"/>
   <path fill="#9ccf67" d="M-13-28h7v3h-7zM-6-25h4v3h-4zM-1-33h3v7h-3zM2-37h4v4H2zM6-25h5v3H6zM11-29h4v3h-4z"/>
  </g>
  <g id="shelf">
   <path fill="#53363b" d="M-19-38h38V0h-38z"/><path fill="#8b4c3e" d="M-17-33h34v30h-34z"/>
   <path fill="#e79557" d="M-20-40h40v6h-40zM-17-20h34v3h-34zM-18-5h36v2h-36z"/>
   <path fill="#ffcc81" d="M-20-40h40v2h-40zM-16-31h4v11h-4zM-7-15h4v10h-4zM6-29h3v9H6zM10-14h5v9h-5z"/>
   <path fill="#49b3a1" d="M-11-29h4v9h-4zM-15-14h6v9h-6zM0-16h4v11H0zM10-31h6v11h-6z"/>
   <path fill="#ed6860" d="M-6-32h4v12h-4zM-1-27h5v7h-5zM5-12h3v7H5z"/>
  </g>
  <g id="board">
   <path fill="#8a5943" d="M-17 0h3v10h-3zM14 0h3v10h-3z"/>
   <path fill="#744437" d="M-23-27h46V0h-46z"/><path fill="#fff7d8" d="M-21-25h42v22h-42z"/>
   <path fill="#448173" d="M-18-22h16v2h-16zM-18-18h10v1h-10zM-18-14h5v7h-5zM-11-11h9v1h-9z"/>
   <path fill="#ffa651" d="M2-20h7v8H2zM12-14h5v6h-5z"/><path fill="#e97062" d="M11-23h7v6h-7zM0-10h6v5H0z"/>
  </g>
  <g id="sofa">
   <path fill="#613e41" d="M-35-27h70V0h-70z"/><path fill="#226456" d="M-34-26h68v23h-68z"/>
   <path fill="#4da384" d="M-32-26h64v6h-64zM-26-16h25v8h-25zM1-16h25v8H1zM-33-20h5v14h-5zM28-20h5v14h-5z"/>
   <path fill="#92cf8b" d="M-30-26h60v2h-60zM-26-16h25v2h-25zM1-16h25v2H1z"/>
   <path fill="#ffb74e" d="M-23-23h12v10h-12z"/><path fill="#ec7961" d="M15-22h9v8h-9z"/>
  </g>
  <g id="desk">
   <ellipse cy="-1" rx="32" ry="5" fill="var(--desk-shadow)"/>
   <path fill="#563740" d="M-30-25h60v16h-3V0h-5v-9h-44V0h-5v-9h-3z"/>
   <path fill="#a4573f" d="M-28-16h56v5h-56zM-26-9h2v7h-2zM23-9h2v7h-2z"/>
   <path fill="#ffce8b" d="M-29-24h58v10h-58z"/><path fill="#ffe7a9" d="M-29-16h58v2h-58z"/>
   <path fill="#804639" d="M-26-11h16v9h-16z"/><path fill="#d8874c" d="M-25-9h14v5h-14z"/><path fill="#ffcf89" d="M-20-8h4v2h-4z"/>
  </g>
  <g id="mug"><path fill="#7b4645" d="M-4-8h8v8h-8zM4-7h3v5H4z"/><path fill="#fff1ca" d="M-3-7h6v6h-6zM4-6h2v3H4z"/><path fill="#c76149" d="M-2-6h4v1h-4z"/></g>
  <g id="lamp">
   <circle cy="-19" r="34" fill="url(#lamplight)"/>
   <path fill="#733f36" d="M-6-3H6v3H-6zM-1-15h2v12h-2z"/><path fill="#ffae36" d="M-6-28H6v4h2v6h2v4h-20v-4h2v-6h2z"/>
   <path fill="#fff7be" d="M-10-18h20v4h-20zM-5-26h4v7h-5z"/>
  </g>
  <g id="rug">
   <path stroke="#ffdf9b" strokeWidth="4" strokeDasharray="2 2" d="M-53-16v32M53-16v32"/>
   <path fill="#c2714f" d="M-52-17H52v36H-52z"/><path fill="#32756b" d="M-51-17H51v34H-51z"/><path fill="none" stroke="#7cc6a0" strokeWidth="2" d="M-47-13h94v26h-94z"/><path fill="#ffce81" d="M-45 0l4-4 4 4-4 4zM37 0l4-4 4 4-4 4zM-2 6h4v4h-4z"/></g>
 </defs>;
});

const outfits = ["#238673","#ed7860","#7061bd","#eca242","#3283ae","#c35e96"];
const skin = ["#ffbd83","#aa6040","#ffcb91","#874831","#d58a59","#f7af75"];
const hair = ["#623735","#372738","#864830","#33293b","#3c2930","#c45732"];

function Person({id,x,y,walking=false}:{id:number;x:number;y:number;walking?:boolean}) {
 const i = id % outfits.length;
 return <g transform={`translate(${x} ${y})`} fill="#302638">
  <g className={walking ? "commute" : undefined} style={{animationDelay:`-${id*1.7}s`}}>
   <ellipse rx="11" ry="3" opacity=".26"/>
   <g className={walking ? "footstep" : undefined}>
    <path d="M-7-10h6V0h-6z"/><path fill="#fff1cc" d="M-7-2h5v2h-5z"/>
   </g>
   <g className={walking ? "footstep" : undefined} style={{animationDelay:"-.24s"}}>
    <path d="M1-10h6V0H1z"/><path fill="#fff1cc" d="M2-2h5v2H2z"/>
   </g>
   <g className={walking ? "stride" : "breathing"} style={{animationDelay:`-${i*.65}s`}}>
    <path d="M-6-18H6v2h3v9H-9v-9h3z"/><path fill={outfits[i]} d="M-6-17H6v3h2v5H-8v-5h2z"/>
    <path fill="#fff7da" d="M-4-17h8v2h-8zM-2-15h4v2h-4z"/>
    <path fill={skin[i]} d="M-9-11h4v4h-4zM5-11h4v4H5z"/>
    <path fill={hair[i]} d="M-8-31H8v3h3v10H8v3H-8v-3h-3v-10h3z"/>
    {i%2 === 1 && <path fill={hair[i]} d="M-8-33h9v3h5v3h-15v13h-4v-14h5zM9-24h3v10H8z"/>}
    <path fill={skin[i]} d="M-7-25H7v3h2v3H6v3H-6v-3h-3v-3h2z"/>
    <path fill={hair[i]} d="M-8-28H8v3H5v2H2v-2h-5v2h-3v2h-2z"/>
    <path className="blink" style={{animationDelay:`-${id*.7}s`}} d="M-5-22h2v3h-2zM3-22h2v3H3z"/><path d="M-1-18h2v1h-2z"/>
    {i===2 && <path fill="none" stroke="#412d39" d="M-7-23h6v5h-6zM1-23h6v5H1zM-1-21h2"/>}
    {id===0 && <>
     <path fill="#a53428" d="M-11-25v-5h3v-4h4v-2h8v2h4v4h3v5z"/>
     <path fill="#f26131" d="M-10-26v-3h3v-4h4v-2h6v2h4v4h3v3z"/>
     <path fill="#ffb348" d="M-10-29h20v2h-20zM-5-33h3v3h-3z"/>
    </>}
   </g>
   {walking && <use href="#mug" x="6" y="-8"/>}
  </g>
 </g>;
}

function Workstation({id,x,y}:{id:number;x:number;y:number}) {
 return <g transform={`translate(${x} ${y})`}>
  {id===0 && <ellipse cx="-14" cy="-23" rx="54" ry="39" fill="url(#lamplight)"/>}
  <path fill="#4a3441" d="M-13-39h26v27h-26z"/><path fill="#9e5742" d="M-11-37h22v23h-22z"/>
  <Person id={id} x={0} y={-14}/>
  <use href="#desk"/>
  <g className="typing" style={{animationDelay:`-${id*.13}s`}}><path fill={skin[id%6]} d="M-13-25h5v4h-5zM8-25h5v4H8z"/></g>
  <ellipse cy="-25" rx="24" ry="19" fill="url(#display-light)"/>
  <path fill="#283249" d="M-11-30h22v12h2v2h-26v-2h2z"/><path fill="var(--laptop)" d="M-10-29h20v10h-20z"/>
  <path fill="#99b8c1" d="M-10-29h20v1h-20zM-13-18h26v1h-26z"/><path fill="#ffdf84" d="M-2-25h4v4h-4z"/>
  <use href="#mug" x="20" y="-18"/><path className="steam" fill="#fffbd6" d="M19-28h2v-3h-2zM21-32h2v-3h-2z"/>
  {id===0 ? <use href="#lamp" x="-21" y="-18"/> : <path fill="#fff1c0" d="M-25-22h10v6h-10z"/>}
 </g>;
}

function Cat({chair}:{chair:boolean}) {
 return <g transform={chair ? "translate(0 84)" : "translate(0 47)"}>
  {chair && <><path fill="#493646" d="M-16-28h32V4H3v6h11v4h-28v-4h11V4h-13z"/><path fill="#88569a" d="M-14-26h28V0h-28z"/><path fill="#d59cbd" d="M-13-25h26v3h-26zM-14-6h28v4h-28z"/></>}
  <ellipse cy="1" rx="15" ry="3" fill="#6a3842" opacity=".3"/>
  <g className="breathing">
   <path fill="#a7462c" d="M-13 0v-12h3v3h5v-3h2v4H8v2h3v6z"/>
   <path fill="#ff9b43" d="M-12-8h9v2H8v5h-20z"/><path fill="#fff2ca" d="M-11-4h6v3h-6zM0-3h9v2H0z"/>
   <path fill="#5b3331" d="M-11-6h2v1h-2zM-7-6h2v1h-2zM1-6h2v2H1zM5-6h2v2H5z"/>
   <path className="tail" fill="#de6228" d="M7-2h6v-5h3v7H7z"/>
  </g>
  {!chair && <path className="steam" fill="#aa7953" d="M-15-19h5v2h-2v1h-1v1h3v1h-5v-2h1v-1h1v-1h-2z"/>}
 </g>;
}

function Bedroom() {
 return <g>
  <path fill="#6c3f39" d="M-94-17h38v51h-38z"/><path fill="#ffd7a3" d="M-92-14h34v44h-34z"/>
  <path fill="#fff6dc" d="M-88-12h26V1h-26z"/><path fill="#dba681" d="M-88-2h26v3h-26z"/>
  <path fill="#436d93" d="M-93 3h36v27h-36z"/><path fill="#7dbcc1" d="M-93 3h36v20h-36z"/>
  <path fill="#c0e2ce" d="M-93 4h36v4h-36zM-93 16h36v2h-36zM-87 3h2v20h-2zM-68 3h2v20h-2z"/>
  <use href="#shelf" x="76" y="8"/><use href="#ficus" x="81" y="49"/>
  <use href="#ficus" x="-70" y="-29"/>
 </g>;
}

function Moment({chapter}:{chapter:number}) {
 const note = ["", "Hello!", "First user!", "Grant approved!", "", ""][chapter];
 const w = note ? note.length * 3.7 + 10 : 15;
 return <g className="speech">
  <path fill="#fff8da" stroke="#4b3040" strokeWidth="2" d={`M${-w} -73h${2*w}v22H4l-6 6v-6h${2-w}z`}/>
  {note ? <text textAnchor="middle" x="0" y="-58" fontSize="12" fontFamily="monospace" fontWeight="bold" fill="#294839">{note}</text> : <>
   <path fill="#ffbf2f" stroke="#9f5126" d="M-3-56v-3h-2v-7h2v-2h6v2h2v7H3v3z"/>
   <path fill="#694133" d="M-3-55h6v2h-6zM-10-64h3v2h-3zM7-64h3v2H7z"/>
  </>}
 </g>;
}

function Celebration() {
 return <g>
  <g className="breathing">
   <path fill="#fff1be" stroke="#92442e" strokeWidth="2" d="M-21 32h42v25h-42z"/>
   <path fill="none" stroke="#ca6439" strokeWidth="2" d="M-20 33 0 47 20 33M-20 56l14-12m12 0 14 12"/>
   <circle cy="46" r="7" fill="#e55234"/><path stroke="#fff1ac" strokeWidth="2" fill="none" d="M-4 46l3 3 5-6"/>
  </g>
  {Array.from({length:36},(_,i)=><rect key={i} x={(i*67)%382-191} y={-60+i%5*8} width="4" height="6" className="confetti" fill={["#ff6142","#ffe451","#6fecc7","#fff5dc"][i%4]} style={{animationDelay:`-${i*.21}s`}}/>)}
 </g>;
}

// Stepped plank ends leave the map visible between the rooms. No perimeter walls.
function Deck({x,y,w,h,surface="oak"}:{x:number;y:number;w:number;h:number;surface?:"oak"|"tiles"|"lawn"}) {
 const outline = `M14 0H${w-20}v5h12v8h8V${h-16}h-8v9h-15v7H20v-5H8v-9H0V12h6V5h8z`;
 return <g transform={`translate(${x-w/2} ${y})`}>
  <path fill={surface==="lawn" ? "#315a40" : "#975940"} transform="translate(0 5)" d={outline}/>
  <path fill={`url(#${surface})`} d={outline}/>
  <path fill="#ffefaf" opacity=".55" d={`M14 0H${w-20}v2H14z`}/>
 </g>;
}

function BreakRoom({offset}:{offset:number}) {
 return <g>
  <g transform={`translate(${-offset+97} 74)`}>
   <use href="#sofa" x="-97" y="-8"/>
   <path fill="#79433a" d="M-119-3h45v15h-45z"/><path fill="#fbd597" d="M-118-2h43V9h-43z"/>
   <path fill="#fff1c1" d="M-107-6h21V8h-21z"/><ellipse cx="-97" cy="1" rx="9" ry="6" fill="#efa938"/>
   <path fill="#c64c35" d="M-103-1h3v3h-3zM-98 3h3v2h-3zM-94-3h3v3h-3z"/>
  </g>
  <use href="#shelf" x={offset} y="76"/>
 </g>;
}

function Wings() {
 return <g>
  {/* North meeting table and tiled kitchenette. */}
  <g transform="translate(103 -67)">
   <use href="#board" x="-231" y="-35"/>
   <Person x={-248} y={7} id={7}/><Person x={-216} y={7} id={8}/>
   <path fill="#69403c" d="M-267-6h70v26h-70z"/><path fill="#fcc27e" d="M-265-4h66v18h-66z"/>
   <path fill="#ffebbf" d="M-250 0h16v10h-16zM-227 1h11v8h-11z"/><use href="#mug" x="-260" y="6"/>
   <use href="#ficus" x="-282" y="8"/>
  </g>
  <g transform="translate(-99 -76)">
   <use href="#ficus" x="282" y="7"/>
   <path fill="#35605a" d="M197-24h69v34h-69z"/><path fill="#86ad83" d="M200-7h18V7h-18zM221-7h20V7h-20zM244-7h19V7h-19z"/>
   <path fill="#fff2ca" d="M195-24h73v12h-73zM213-5h3v3h-3zM236-5h3v3h-3zM246-5h3v3h-3z"/>
   <path fill="#334251" d="M201-39h20v22h-20zM241-21h18v6h-18z"/><path fill="#aeccbb" d="M203-36h15v4h-15zM249-21v-9h7v2h-4v7z"/>
   <use href="#mug" x="211" y="-17"/><use href="#mug" x="230" y="-14"/><path className="steam" fill="#ffffff" d="M227-25h2v-5h-2zM229-30h2v-5h-2z"/>
  </g>
  {/* South games room and engineering desks. */}
  <g transform="translate(-101 67)">
   <use href="#rug" x="217" y="100"/>
   <Person x={171} y={110} id={9}/><Person x={264} y={110} id={10}/>
   <path fill="#234059" d="M180 79h76v37h-5v6h-4v-6h-58v6h-4v-6h-5z"/>
   <path fill="#238a9e" stroke="#ffeece" strokeWidth="2" d="M183 81h70v29h-70z"/>
   <path stroke="#fff4d1" d="M183 95h70"/><path fill="#233f55" d="M217 75h3v36h-3z"/>
   <path className="paddle" fill="#f3634e" d="M175 86h6v8h-6z"/>
   <path className="paddle" style={{animationDelay:"-.95s"}} fill="#f3634e" d="M255 88h6v8h-6z"/>
   <g className="chatter">
    <path fill="#fff6d4" stroke="#372634" d="M252 53h26v15h-14l-4 4v-4h-8z"/>
    <path fill="#dc493a" d="M259 58h2v-2h3v2h2v-2h3v2h2v3h-2v2h-2v2h-4v-2h-2v-2h-2z"/>
   </g>
   <g className="rally"><circle className="bounce" cx="181" cy="85" r="3" fill="#fffdea"/></g>
  </g>
  <Workstation id={11} x={-144} y={174}/><Workstation id={12} x={-70} y={174}/>
  <use href="#ficus" x="-184" y="158"/><use href="#ficus" x="-25" y="175"/>
  <use href="#ficus" x="-44" y="-70"/><use href="#ficus" x="44" y="-70"/>
  <use href="#board" y="-50"/>
 </g>;
}

const Garden = memo(function Garden({occupied}:{occupied:boolean}) {
 return <g>
  <Deck x={0} y={-205} w={384} h={74} surface="lawn"/>
  <path fill="#dfc384" d="M-155-161h310v16h-310zM-12-161h24v31h-24z"/>
  <path fill="#fff1ba" d="M-8-150h16v4H-8zM-8-142h16v4H-8zM-8-134h16v4H-8z"/>
  {[-157,-107,107,157].map(x=><g key={x} transform={`translate(${x} -182)`}>
   <path fill="#693e38" d="M-22-12h44v14h-44z"/><path fill="#c88051" d="M-21-9h42v8h-42z"/>
   <use href="#ficus" x="-9" y="-6"/><use href="#ficus" x="9" y="-6"/>
   <path fill="#ff9987" d="M-18-24h5v5h-5zM10-21h5v5h-5z"/>
  </g>)}
  <path stroke="#76453c" strokeWidth="2" fill="none" d="M-81-178v-43q81 30 162 0v43"/>
  {Array.from({length:9},(_,i)=><path key={i} transform={`translate(${(i-4)*18} ${-206-(i-4)**2*.75})`} fill={["#fff2a4","#f47950","#74dfca"][i%3]} d="M-6 0H6L0 11z"/>)}
  {occupied && <>
   <use href="#sofa" x="-139" y="-148"/>
   <Person id={13} x={-152} y={-148}/><Person id={14} x={-125} y={-148}/>
   <Person id={15} x={-52} y={-151} walking/><Person id={16} x={48} y={-153} walking/>
   <Person id={17} x={107} y={-149}/><Person id={18} x={148} y={-154}/>
   <path fill="#5ac0cd" d="M154-173h14v9h-14zM164-171l12-6v4l-10 7z"/>
   <path className="drips" fill="#dafdff" d="M177-180h2v3h-2zM181-181h2v4h-2zM185-178h2v4h-2z"/>
  </>}
 </g>;
});

// Fixed landmarks stay mounted while the camera moves, so their animation clocks keep running.
const Interior = memo(function Interior({chapter,funded}:{chapter:number;funded:boolean}) {
 return <g>
  <use href="#rug" y="29"/>
  {chapter === 0 ? <Bedroom/> : <>
   <Workstation id={1} x={-72} y={21}/><Workstation id={2} x={72} y={21}/>
  </>}
  <Workstation id={0} x={0} y={21}/>
  {chapter < 4 && <Moment chapter={chapter}/>}
  {chapter >= 2 && <>
   <Workstation id={3} x={-57} y={funded ? 119 : 109}/><Workstation id={4} x={57} y={funded ? 119 : 109}/>
   {chapter < 4 && <><use href="#ficus" x="-127" y="14"/><use href="#ficus" x="127" y="14"/></>}
  </>}
  {funded && <>
   <Person id={5} x={-75} y={61} walking/><Person id={6} x={75} y={61} walking/>
   {chapter === 3 ? <Celebration/> : <Wings/>}
  </>}
  <g transform={chapter===3 ? "translate(0 45)" : undefined}><Cat chair={chapter>=4}/></g>
 </g>;
});

function Office({width,height,top,bottom,terrace,chapter,funded}:Frame) {
 const wings = chapter >= 4;
 const side = Math.min(184,width/2-49);
 const boardX = chapter >= 2 ? 94 : 70;
 return <svg className="office-world" aria-hidden="true" viewBox={`${-width/2} ${-top} ${width} ${height}`} shapeRendering="crispEdges">
  <Furniture/>
  {wings && <>
   {/* Walkways go under the adjoining decks. */}
   <path fill="url(#oak)" d="M-36-95h72v75h-72zM-155-92h310v23h-310zM-174 7h348v24h-348zM-22 120h44v55h-44zM-72 152H79v21H-72z"/>
   <Deck x={-131} y={-116} w={145} h={76}/>
   <Deck x={131} y={-113} w={145} h={69} surface="tiles"/>
   <Deck x={-105} y={139} w={204} h={bottom-148}/>
   <Deck x={116} y={139} w={157} h={bottom-148}/>
   {[-1,1].map(sign=><g key={sign} transform={`translate(${sign*side} 0)`}>
    <Deck x={0} y={-18} w={88} h={119}/>
    <use href={sign===1 ? "#ficus" : "#shelf"} y="3"/>
   </g>)}
  </>}
  {terrace > 0 && <>
   <path fill="url(#oak)" d="M-19-134h38v48h-38z"/>
   <path stroke="#ffe19d" strokeWidth="30" strokeDasharray="2 6" d="M0-131v37"/>
   <g transform={`translate(0 -131) scale(${terrace}) translate(0 131)`}>
    <Garden occupied={chapter === 5}/>
   </g>
  </>}
  {chapter >= 1 && <>
   {!wings && [-1,1].map(sign=><Deck key={sign} x={sign*side} y={35} w={88} h={Math.min(61,bottom-43)}/>)}
   <Deck x={0} y={28} w={chapter===1 ? 206 : 221} h={wings ? 102 : bottom-39}/>
   {chapter===3 && <use href="#rug" y={bottom-36}/>}
  </>}
  <Deck x={0} y={wings ? -28 : 38-top} w={wings ? 232 : Math.min(286,width-16)} h={wings ? 84 : top+18}/>
  {!wings && <>
   <use href="#board" x={boardX} y={40-top}/>
   {chapter>0 && <use href="#board" x={-boardX} y={40-top}/>}
   {chapter===3 && <><use href="#ficus" x="-127" y={54-top}/><use href="#ficus" x="127" y={54-top}/></>}
  </>}
  {chapter >= 1 && <g transform={`translate(0 ${Math.min(0,bottom-99)})`}><BreakRoom offset={side}/></g>}
  <Interior chapter={chapter} funded={funded}/>
 </svg>;
}
