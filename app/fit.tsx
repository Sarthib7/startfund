import { fitLevel } from "../lib/match-copy";
import type { SignalState } from "../lib/match-insights";

const states:Record<SignalState,string>={yes:"Fits",unclear:"Not clear",no:"Doesn’t fit"};
// Shape and color both carry the state: a check, a dash or a cross.
const shapes:Record<SignalState,string>={yes:"m5 8.3 2.1 2.1L11.2 6",unclear:"M5.2 8h5.6",no:"m5.7 5.7 4.6 4.6m0-4.6-4.6 4.6"};

export function SignalMark({state,label=states[state]}:{state:SignalState;label?:string}){
 return <svg className={`ws-mark ws-mark-${state}`} width="18" height="18" viewBox="0 0 16 16" role="img" aria-label={label} fill="none" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
  <circle cx="8" cy="8" r="7.2"/><path d={shapes[state]}/>
 </svg>;
}

// The two gaps in the track are where the words change: 50 (possible) and 70 (strong).
export function FitMeter({score,scale=false}:{score:number;scale?:boolean}){
 return <div className={`ws-meter ws-meter-${fitLevel(score)}`} aria-hidden="true">
  <div><i style={{width:`${score}%`}}/></div>
  {scale&&<p><span>Check first</span><span>Possible</span><span>Strong</span></p>}
 </div>;
}
