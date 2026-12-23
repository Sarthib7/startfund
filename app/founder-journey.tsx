"use client";

import { memo, useEffect, useRef, useState } from "react";
import { SkillCopy } from "./skill-copy";

// Every floor plan is centred on the original desk. Widths are half-spans in art pixels.
const chapters = [
 {name:"Idea", team:1, span:104, floor:62, title:"One desk. One idea.", text:"It’s nearly midnight. You’re still working on a problem worth solving."},
 {name:"Team", team:3, span:159, floor:79, title:"Two friends pull up chairs.", text:"You sketch the first version together. Someone orders pizza."},
 {name:"MVP", team:5, span:203, floor:98, title:"Your first user signs up.", text:"The prototype works. Now you need time to turn it into a product."},
 {name:"Funding", team:7, span:248, floor:116, title:"The grant comes through.", text:"Your agent found a match with Startfund. You applied. Today, the answer is yes."},
 {name:"Office", team:13, span:305, floor:146, title:"You’ve outgrown the garage.", text:"The team moves into its first office. The cat claims the best chair."},
 {name:"Growth", team:19, span:350, floor:156, title:"What will you build?", text:"Give this command to your agent to start your funding search."},
];
const clamp = (n:number) => Math.min(1, Math.max(0, n));

export function journeyFrame(progress:number) {
 const step = clamp(progress) * (chapters.length - 1);
 const from = chapters[Math.floor(step)], to = chapters[Math.ceil(step)];
 const mix = (a:number, b:number) => a + (b-a)*(step % 1);
 const chapter = Math.round(step);
 const terrace = 94 * clamp(step - 4);
 const bottom = mix(from.floor, to.floor);
 return {...chapters[chapter], chapter, funded:chapter >= 3, terrace, bottom,
  width:2 * mix(from.span, to.span), height:72 + bottom + terrace};
}

type Frame = ReturnType<typeof journeyFrame>;

export function FounderJourney({guideUrl}:{guideUrl:string}) {
 const root = useRef<HTMLElement>(null);
 const stage = useRef<HTMLDivElement>(null);
 const [progress,setProgress] = useState<number | null>(null);
 const [paused,setPaused] = useState(false);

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
  window.scrollTo(0, Math.ceil(top + distance * index / (chapters.length-1)));
 }
 const frame = journeyFrame(progress ?? 1);
 return <section className="founder-journey" id="journey" ref={root} aria-label="The founder’s journey" data-paused={paused || undefined}>
  <div ref={stage} className="trail-stage">
   <div className="trail-controls">
    <div role="group" aria-label="Journey chapters">
     {chapters.map(({name},i) => <button type="button" key={name} aria-pressed={frame.chapter===i} onClick={()=>goTo(i)}>
      <span>0{i+1}</span>{name}
     </button>)}
    </div>
    <a href="#examples">Skip to examples ↓</a>
   </div>
   <div className="trail-window">
    <img className="office-sky" src="/brand/founder-journey.svg" alt="" width="800" height="320"/>
    <Office {...frame}/>
    <div className="office-hud">
     <span><i/>{frame.team === 1 ? "Solo founder" : `Team of ${frame.team}`}</span>
     <button type="button" onClick={()=>setPaused(!paused)} aria-label={paused ? "Resume office animation" : "Pause office animation"}>
      <svg viewBox="0 0 12 12" width="12" height="12" fill="currentColor" aria-hidden="true"><path d={paused ? "M2 0 12 6 2 12z" : "M1 0h4v12H1zM7 0h4v12H7z"}/></svg>
     </button>
    </div>
    <div className="trail-progress" style={{transform:`scaleX(${progress ?? 1})`}}/>
   </div>
   <div className="trail-caption">
    <div><h2>{frame.title}</h2><p>{frame.text}</p></div>
    {frame.chapter === chapters.length-1 ? <div className="server-url"><code>curl -fsS {guideUrl}</code><SkillCopy label="Copy setup command" value={`curl -fsS ${guideUrl}`} iconOnly/></div> :
     <span className="landing-label">Scroll to grow ↓</span>}
   </div>
  </div>
 </section>;
}

// Shared pixel tiles and props. All furniture is drawn from its floor contact point.
const Furniture = memo(function Furniture() {
 return <defs>
  <pattern id="oak" width="70" height="18" patternUnits="userSpaceOnUse">
   <path fill="#e6ab71" d="M0 0h70v18H0z"/><path fill="#efba7f" d="M0 0h46v9H0zM23 9h47v9H23z"/>
   <path fill="#ca875c" d="M0 0h70v1H0zM0 9h70v1H0zM46 1h1v8h-1zM22 10h1v8h-1z"/>
   <path fill="#ffd298" d="M2 1h42v1H2zM23 10h45v1H23zM33 15h11v1H33zM54 4h9v1h-9z"/>
   <path fill="#bd7d56" opacity=".6" d="M4 6h8v1H4zM27 5h14v1H27zM14 14h6v1h-6zM48 13h5v1h-5z"/>
  </pattern>
  <pattern id="brick" width="32" height="14" patternUnits="userSpaceOnUse">
   <path fill="#e6a079" d="M0 0h32v14H0z"/><path fill="#f4be92" d="M0 0h32v1H0zM0 7h32v1H0zM6 0h1v7H6zM23 7h1v7h-1z"/>
  </pattern>
  <pattern id="facade" width="58" height="46" patternUnits="userSpaceOnUse">
   <path fill="#244455" d="M0 0h58v46H0z"/><path fill="#162e43" d="M0 0h58v5H0zM9 10h40v31H9z"/>
   <path fill="#527888" d="M12 12h34v25H12z"/><path fill="#ffd184" d="M12 12h10v25H12zM25 12h9v25h-9z"/>
   <path fill="#22364a" d="M12 19h34v2H12zM21 12h2v25h-2zM34 12h2v25h-2z"/>
  </pattern>
  <g id="view">
   <path fill="#60403e" d="M-25-30h50V0h-50z"/><path fill="#5d6191" d="M-23-28h46v25h-46z"/>
   <path fill="#b985a8" d="M-23-15h46V-3h-46z"/><path fill="#374568" d="M-23-13h6v-7h7v10h7v-5h10v5h7v-12h5v11h4v8h-46z"/>
   <path fill="#ffe29a" d="M-15-18h2v3h-2zM-15-12h2v2h-2zM-9-8h2v2h-2zM4-12h2v2H4zM16-18h1v3h-1zM16-11h1v3h-1zM8-23h1v1H8zM-6-25h1v1h-1z"/>
   <path fill="#ffda93" d="M-26-31h52v2h-52zM-27-3h54v3h-54zM-1-29h2v26h-2zM-23-21h46v1h-46z"/>
   <path fill="#b46648" d="M-27 0h54v2h-54zM-25-27h50v2h-50z"/>
  </g>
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
   <path fill="#673846" opacity=".32" d="M-32-9h64V3h-64z"/>
   <path fill="#563740" d="M-30-25h60v16h-3V0h-5v-9h-44V0h-5v-9h-3z"/>
   <path fill="#a4573f" d="M-28-16h56v5h-56zM-26-9h2v7h-2zM23-9h2v7h-2z"/>
   <path fill="#ffce8b" d="M-29-24h58v10h-58z"/><path fill="#ffe7a9" d="M-29-16h58v2h-58z"/>
   <path fill="#804639" d="M-26-11h16v9h-16z"/><path fill="#d8874c" d="M-25-9h14v5h-14z"/><path fill="#ffcf89" d="M-20-8h4v2h-4z"/>
  </g>
  <g id="mug"><path fill="#7b4645" d="M-4-8h8v8h-8zM4-7h3v5H4z"/><path fill="#fff1ca" d="M-3-7h6v6h-6zM4-6h2v3H4z"/><path fill="#c76149" d="M-2-6h4v1h-4z"/></g>
  <g id="lamp">
   <circle cy="-21" r="22" fill="#ffda61" opacity=".16"/><circle cy="-19" r="15" fill="#ffdc68" opacity=".25"/>
   <path fill="#733f36" d="M-6-3H6v3H-6zM-1-15h2v12h-2z"/><path fill="#ffae36" d="M-6-28H6v4h2v6h2v4h-20v-4h2v-6h2z"/>
   <path fill="#fff7be" d="M-10-18h20v4h-20zM-5-26h4v7h-5z"/>
  </g>
  <g id="rug"><path fill="#c2714f" d="M-52-17H52v36H-52z"/><path fill="#32756b" d="M-51-17H51v34H-51z"/><path fill="none" stroke="#7cc6a0" strokeWidth="2" d="M-47-13h94v26h-94z"/><path fill="#ffce81" d="M-44-2h5v5h-5zM39-2h5v5h-5zM-2 6h4v4h-4z"/></g>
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
  <path fill="#4a3441" d="M-13-39h26v27h-26z"/><path fill="#9e5742" d="M-11-37h22v23h-22z"/>
  <Person id={id} x={0} y={-14}/>
  <use href="#desk"/>
  <g className="typing" style={{animationDelay:`-${id*.13}s`}}><path fill={skin[id%6]} d="M-13-25h5v4h-5zM8-25h5v4H8z"/></g>
  <path fill="#283249" d="M-11-30h22v12h2v2h-26v-2h2z"/><path fill="#55647a" d="M-10-29h20v10h-20z"/>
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
  {!chair && <path className="steam" fill="#fff4c5" d="M-15-19h5v2h-2v1h-1v1h3v1h-5v-2h1v-1h1v-1h-2z"/>}
 </g>;
}

function Bedroom() {
 return <g>
  <path fill="#6c3f39" d="M-94-17h38v51h-38z"/><path fill="#ffd7a3" d="M-92-14h34v44h-34z"/>
  <path fill="#fff6dc" d="M-88-12h26V1h-26z"/><path fill="#dba681" d="M-88-2h26v3h-26z"/>
  <path fill="#436d93" d="M-93 3h36v27h-36z"/><path fill="#7dbcc1" d="M-93 3h36v20h-36z"/>
  <path fill="#c0e2ce" d="M-93 4h36v4h-36zM-93 16h36v2h-36zM-87 3h2v20h-2zM-68 3h2v20h-2z"/>
  <use href="#shelf" x="76" y="16"/><use href="#ficus" x="81" y="49"/>
  <circle cx="-68" cy="-49" r="11" fill="#803f36"/><circle cx="-68" cy="-49" r="9" fill="#fff3bf"/>
  <path stroke="#563941" strokeWidth="2" fill="none" d="M-68-55v6l-5 3"/>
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

function BreakRoom({compact=false}:{compact?:boolean}) {
 return <g transform="translate(0 76)">
  <use href="#sofa" x="-97" y="-8"/>
  <path fill="#79433a" d="M-119-3h45v15h-45z"/><path fill="#fbd597" d="M-118-2h43V9h-43z"/>
  <path fill="#fff1c1" d="M-107-6h21V8h-21z"/><ellipse cx="-97" cy="1" rx="9" ry="6" fill="#efa938"/>
  <path fill="#c64c35" d="M-103-1h3v3h-3zM-98 3h3v2h-3zM-94-3h3v3h-3z"/>
  <use href="#shelf" x="108" y="-7"/>
  {!compact && <><use href="#ficus" x="-147" y="-5"/><use href="#ficus" x="145" y="-3"/></>}
 </g>;
}

function Wings() {
 return <g>
  {/* A glass meeting room and the kitchenette flank the original workbenches. */}
  <path fill="#395e66" d="M-189-67h5V46h-5zM184-67h5V46h-5z"/>
  <path fill="#c7efe1" opacity=".55" d="M-188-64h2V45h-2zM185-64h2V45h-2z"/>
  <use href="#board" x="-231" y="-35"/>
  <Person x={-248} y={7} id={7}/><Person x={-216} y={7} id={8}/>
  <path fill="#69403c" d="M-267-6h70v26h-70z"/><path fill="#fcc27e" d="M-265-4h66v18h-66z"/>
  <path fill="#ffebbf" d="M-250 0h16v10h-16zM-227 1h11v8h-11z"/><use href="#mug" x="-260" y="6"/>
  <use href="#ficus" x="-207" y="42"/>
  <path fill="#35605a" d="M197-24h69v34h-69z"/><path fill="#86ad83" d="M200-7h18V7h-18zM221-7h20V7h-20zM244-7h19V7h-19z"/>
  <path fill="#fff2ca" d="M195-24h73v12h-73zM213-5h3v3h-3zM236-5h3v3h-3zM246-5h3v3h-3z"/>
  <path fill="#334251" d="M201-39h20v22h-20zM241-21h18v6h-18z"/><path fill="#aeccbb" d="M203-36h15v4h-15zM249-21v-9h7v2h-4v7z"/>
  <use href="#mug" x="211" y="-17"/><use href="#mug" x="230" y="-14"/><path className="steam" fill="#ffffff" d="M227-25h2v-5h-2zM229-30h2v-5h-2z"/>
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
  <use href="#sofa" x="-218" y="98"/><use href="#ficus" x="-260" y="98"/>
  <path fill="#994936" d="M-245 109h55v17h-55z"/><path fill="#fdc588" d="M-243 109h51v13h-51z"/>
  <use href="#mug" x="-236" y="118"/><use href="#mug" x="-201" y="117"/>
  <Workstation id={11} x={-91} y={125}/><Workstation id={12} x={91} y={125}/>
  <use href="#ficus" x="-43" y="128"/><use href="#ficus" x="43" y="128"/>
 </g>;
}

const Garden = memo(function Garden({occupied}:{occupied:boolean}) {
 return <g>
  <path fill="#355552" d="M-339-159h678v85h-678z"/>
  <path fill="#80ad69" d="M-335-153h670v80h-670z"/>
  <path fill="#507e55" d="M-333-151h666v20h-666zM-333-83h666v9h-666z"/>
  <path fill="#edc690" d="M-333-107h666v16h-666zM-18-146h36v70h-36z"/>
  {[-309,-256,-203,-150,-97,-44,44,97,150,203,256,309].map(x=><g key={x} transform={`translate(${x} -135)`}>
   <path fill="#693e38" d="M-22-12h44v14h-44z"/><path fill="#c88051" d="M-21-9h42v8h-42z"/>
   <use href="#ficus" x="-9" y="-6"/><use href="#ficus" x="9" y="-6"/>
   <path fill="#ff9987" d="M-18-24h5v5h-5zM10-21h5v5h-5z"/>
  </g>)}
  {occupied && <>
  <use href="#sofa" x="-228" y="-92"/><use href="#sofa" x="226" y="-92"/>
  <Person id={13} x={-240} y={-92}/><Person id={14} x={-216} y={-92}/>
  <Person id={15} x={-129} y={-96} walking/><Person id={16} x={101} y={-97} walking/>
  <Person id={17} x={213} y={-91}/><Person id={18} x={286} y={-112}/>
  <path fill="#5ac0cd" d="M292-132h14v9h-14zM302-130l12-6v4l-10 7z"/>
  <path className="drips" fill="#dafdff" d="M315-139h2v3h-2zM319-140h2v4h-2zM323-137h2v4h-2z"/>
  </>}
  <path stroke="#76453c" strokeWidth="2" fill="none" d="M-180-118v-42q180 45 360 0v42"/>
  {Array.from({length:17},(_,i)=><path key={i} transform={`translate(${(i-8)*20} ${-137-(i-8)**2*.28})`} fill={["#fff2a4","#f47950","#74dfca"][i%3]} d="M-6 0H6L0 11z"/>)}
 </g>;
});

// Fixed landmarks stay mounted while the camera moves, so their animation clocks keep running.
const Interior = memo(function Interior({chapter,funded}:{chapter:number;funded:boolean}) {
 return <g>
  <use href="#view" x="0" y="-35"/>
  <use href="#board" x="68" y="-36"/>
  {chapter === 0 ? <Bedroom/> : <>
   <use href="#board" x="-70" y="-36"/>
   <Workstation id={1} x={-72} y={21}/><Workstation id={2} x={72} y={21}/>
  </>}
  {chapter >= 2 && <>
   <use href="#view" x="-146" y="-35"/><use href="#view" x="146" y="-35"/>
   <Workstation id={3} x={-143} y={21}/><Workstation id={4} x={143} y={21}/>
  </>}
  <use href="#rug" y="32"/>
  <Workstation id={0} x={0} y={21}/>
  {chapter < 4 && <Moment chapter={chapter}/>}
  {chapter === 1 && <g transform="translate(4 -8) scale(.85)"><BreakRoom compact/></g>}
  {chapter === 2 && <BreakRoom/>}
  {funded && <>
   <Person id={5} x={-130} y={61} walking/><Person id={6} x={76} y={61} walking/>
   {chapter === 3 ? <>
    <use href="#sofa" x="-152" y="104"/><use href="#shelf" x="172" y="98"/>
    <use href="#board" x="-195" y="-36"/><use href="#view" x="195" y="-35"/>
    <Celebration/>
   </> : <Wings/>}
  </>}
  <g transform={chapter===3 ? "translate(0 38)" : undefined}><Cat chair={chapter>=4}/></g>
 </g>;
});

function Office({width,height,bottom,terrace,chapter,funded}:Frame) {
 const edge = width/2;
 return <svg className="office-world" aria-hidden="true" viewBox={`${-edge-14} ${-90-terrace} ${width+28} ${height+36}`} shapeRendering="crispEdges">
  <Furniture/>
  {terrace > 0 && <g transform={`translate(0 ${(94-terrace)*1.15}) scale(${width/700} 1)`}>
   <Garden occupied={chapter === 5}/>
  </g>}
  <rect x={-edge-4} y="-74" width={width+8} height="640" fill="#19283c"/>
  <rect x={-edge} y="-71" width={width} height="41" fill="url(#brick)"/>
  <rect x={-edge} y="-72" width={width} height="5" fill="#ffdb95"/>
  <rect x={-edge} y="-32" width={width} height={bottom+32} fill="url(#oak)"/>
  <rect x={-edge} y="-33" width={width} height="5" fill="#8d493a"/>
  <rect x={-edge} y="-28" width={width} height="6" fill="#983f34" opacity=".26"/>
  {[-1,1].map(side=><g key={side} transform={`scale(${side} 1) translate(${edge} 0)`}>
   <rect x="-5" y="-71" width="6" height={bottom+71} fill="#84473e"/>
   <rect x="-3" y="-71" width="4" height={bottom+71} fill="#ffcb82"/>
   {chapter > 0 && (chapter < 4 || edge > 295) && <use href="#ficus" x="-18" y={bottom-9}/>}
   {chapter > 2 && (chapter !== 4 || edge > 295) && <use href="#ficus" x="-19" y="14"/>}
   {chapter === 5 && <use href="#shelf" x="-29" y="83"/>}
  </g>)}
  <Interior chapter={chapter} funded={funded}/>
  <g transform={`translate(0 ${bottom})`}>
   <rect x={-edge} width={width} height="450" fill="url(#facade)"/>
   <rect x={-edge} width={width} height="6" fill="#82413b"/>
   <rect x={-edge} width={width} height="3" fill="#ffe0a2"/>
  </g>
 </svg>;
}
