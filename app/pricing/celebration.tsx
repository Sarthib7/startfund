"use client";

import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import type {PaidPlan} from "../../lib/plans";

const colors=["#0f4a35","#2f8f68","#63bf92","#9adeb6","#c4a15d","#f0c27a","#e58b6b","#f7f5e9"];
const duration=3400;
const gravity=1150;
const drag=0.992;

type Particle={x:number;y:number;vx:number;vy:number;rot:number;vr:number;size:number;shape:number;color:string;born:number;life:number;tumble:number};

function makeBurst(width:number,height:number,side:-1|1,start:number){
 const particles:Particle[]=[];
 const scale=Math.min(1.35,Math.max(.8,Math.max(width,height)/900));
 const count=width<600?52:72;
 for(let i=0;i<count;i++){
  // Left and right corners fire upward and inward, with a slight stagger so the burst rolls.
  const angle=side<0
   ? -(Math.PI*(.18+Math.random()*.3))
   : -Math.PI*(.52+Math.random()*.3);
  const speed=(520+Math.random()*720)*scale;
  const delay=Math.random()*180+(i%5===0?120:0);
  particles.push({
   x:side<0?-12:width+12,
   y:height+12,
   vx:Math.cos(angle)*speed,
   vy:Math.sin(angle)*speed,
   rot:Math.random()*Math.PI*2,
   vr:(Math.random()-.5)*14,
   size:7+Math.random()*8,
   shape:i%4,
   color:colors[i%colors.length],
   born:start+delay,
   life:duration-delay+Math.random()*200,
   tumble:Math.random()*Math.PI*2,
  });
 }
 return particles;
}

function drawParticle(context:CanvasRenderingContext2D,particle:Particle,now:number){
 const age=now-particle.born;
 if(age<0)return;
 const fade=age>particle.life*.75?1-(age-particle.life*.75)/(particle.life*.25):1;
 if(fade<=0)return;
 const size=particle.size;
 context.save();
 context.globalAlpha=Math.min(1,fade);
 context.translate(particle.x,particle.y);
 context.rotate(particle.rot);
 context.scale(1,Math.max(.18,Math.abs(Math.cos(particle.tumble))));
 context.fillStyle=particle.color;
 if(particle.shape===0){
  context.fillRect(-size/2,-size*.22,size,size*.44);
 }else if(particle.shape===1){
  context.beginPath();
  context.arc(0,0,size*.34,0,Math.PI*2);
  context.fill();
 }else if(particle.shape===2){
  context.beginPath();
  context.moveTo(0,-size*.44);
  context.lineTo(size*.42,size*.36);
  context.lineTo(-size*.42,size*.36);
  context.closePath();
  context.fill();
 }else{
  context.beginPath();
  context.moveTo(0,-size*.44);
  context.lineTo(size*.34,0);
  context.lineTo(0,size*.44);
  context.lineTo(-size*.34,0);
  context.closePath();
  context.fill();
 }
 context.restore();
}

function Confetti({onDone}:{onDone:()=>void}){
 const canvas=useRef<HTMLCanvasElement>(null);
 const done=useRef(onDone);
 done.current=onDone;
 useEffect(()=>{
  const element=canvas.current;
  const context=element?.getContext("2d");
  if(!element||!context)return;
  let width=window.innerWidth,height=window.innerHeight;
  const resize=()=>{
   const ratio=Math.min(2,window.devicePixelRatio||1);
   width=window.innerWidth;
   height=window.innerHeight;
   element.width=Math.round(width*ratio);
   element.height=Math.round(height*ratio);
   element.style.width=`${width}px`;
   element.style.height=`${height}px`;
   context.setTransform(ratio,0,0,ratio,0,0);
  };
  resize();
  window.addEventListener("resize",resize);
  const start=performance.now();
  const particles=[...makeBurst(width,height,-1,start),...makeBurst(width,height,1,start)];
  let frame=0,previous=start,stopped=false;
  const finish=()=>{
   if(stopped)return;
   stopped=true;
   window.removeEventListener("resize",resize);
   done.current();
  };
  const tick=(now:number)=>{
   if(stopped)return;
   const elapsed=now-start;
   if(elapsed>=duration){
    context.clearRect(0,0,width,height);
    finish();
    return;
   }
   const delta=Math.min(.032,(now-previous)/1000);
   previous=now;
   context.clearRect(0,0,width,height);
   const damping=Math.pow(drag,delta*60);
   for(const particle of particles){
    if(now<particle.born)continue;
    particle.vy+=gravity*delta;
    particle.vx*=damping;
    particle.vy*=damping;
    particle.x+=particle.vx*delta;
    particle.y+=particle.vy*delta;
    particle.rot+=particle.vr*delta;
    particle.tumble+=delta*6.5;
    drawParticle(context,particle,now);
   }
   frame=requestAnimationFrame(tick);
  };
  frame=requestAnimationFrame(tick);
  return ()=>{
   stopped=true;
   cancelAnimationFrame(frame);
   window.removeEventListener("resize",resize);
  };
 },[]);
 return <canvas ref={canvas} className="celebration-confetti" aria-hidden="true"/>;
}

export function Celebration({plan,onClose}:{plan:PaidPlan;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [confetti,setConfetti]=useState(false);
 useEffect(()=>{
  const element=dialog.current;
  if(!element)return;
  const opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(!element.open)element.showModal();
  element.querySelector<HTMLElement>("[data-celebration-focus]")?.focus();
  return ()=>{
   if(element.open)element.close();
   if(opener?.isConnected)opener.focus();
  };
 },[]);
 useEffect(()=>{
  const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)").matches??false;
  if(!reduced)setConfetti(true);
 },[]);
 function close(){
  const element=dialog.current;
  if(element?.open)element.close();
  else onClose();
 }
 return <dialog ref={dialog} className="celebration-dialog" aria-modal="true" aria-labelledby="celebration-title" aria-describedby="celebration-copy"
  onCancel={event=>{event.preventDefault();close();}}
  onClose={onClose}
  onClick={event=>{if(event.target===event.currentTarget)close();}}>
  {confetti&&<Confetti onDone={()=>setConfetti(false)}/>}
  <section className="celebration-card">
   <button type="button" className="celebration-close" aria-label="Close thank-you message" onClick={close}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>
   </button>
   <div className="celebration-mark" aria-hidden="true">
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
     <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z"/>
    </svg>
   </div>
   <p className="celebration-kicker">{plan} is active</p>
   <h2 id="celebration-title">Thank you for supporting Startfund</h2>
   <p id="celebration-copy" className="celebration-copy">We are super hyped to have you in our family.</p>
   <div className="celebration-actions">
    <Link className="primary" href="/app" data-celebration-focus>See your matches</Link>
    <button type="button" className="secondary" onClick={close}>Dismiss</button>
   </div>
  </section>
 </dialog>;
}
