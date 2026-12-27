"use client";
import { useState } from "react";
import { listingStatus, type Match, type Profile } from "../lib/domain";
import { amountFigure, dateFigure, daysLeft, fitLabels, fitLevel, formatDate, shortMoney } from "../lib/match-copy";
import { byCost, dateGroups, fitSignals, signalNames, startWith, weakestSignal, type SignalKey } from "../lib/match-insights";
import { resultOverview } from "../lib/result-overview";
import { FitMeter, SignalMark } from "./fit";

const day=86_400_000,keys=["field","region","stage"] as const;
const monthName=new Intl.DateTimeFormat("en",{month:"short",timeZone:"UTC"});
const plural=(count:number,one:string,many=`${one}s`)=>`${count} ${count===1?one:many}`;

const weakText:Record<SignalKey,(confirmed:number,total:number)=>string>={
 field:(confirmed,total)=>confirmed?`Only ${confirmed} of ${total} clearly mention your field. More detail about what you’re building helps us find closer ones.`:"None of these clearly mention your field. More detail about what you’re building helps us find closer ones.",
 region:(confirmed,total)=>`${confirmed||"None"} of ${total} clearly cover your region. Check the country rules before you spend time on the rest.`,
 stage:(confirmed,total)=>`${confirmed||"None"} of ${total} say they take your stage. That’s usually missing information, so ask before you apply.`,
};

function Timeline({matches,now,onOpen}:{matches:Match[];now:string;onOpen:(match:Match)=>void}){
 const start=Date.parse(now.slice(0,10));
 const months=Math.min(12,Math.max(3,Math.ceil((Date.parse(matches.at(-1)!.deadline!.slice(0,10))-start)/(30.4*day))));
 const from=new Date(start),end=Date.UTC(from.getUTCFullYear(),from.getUTCMonth()+months,from.getUTCDate());
 const at=(time:number)=>`${Math.min(100,(time-start)/(end-start)*100)}%`;
 const ticks=Array.from({length:months},(_,i)=>Date.UTC(from.getUTCFullYear(),from.getUTCMonth()+i+1,1))
  // A month that starts within days of today would print over the word "Today".
  .filter(time=>time<end&&(time-start)/(end-start)>.14);
 // One mark per day; a day with several shows how many.
 const days=[...new Set(matches.map(match=>match.deadline!.slice(0,10)))].filter(date=>Date.parse(date)<=end)
  .map(date=>({date,rows:matches.filter(match=>match.deadline!.startsWith(date))}));
 return <div className={`ws-timeline${ticks.length>6?" ws-timeline-long":""}`} role="group" aria-label={`Deadlines over the next ${months} months`}>
  <span className="ws-timeline-now">Today</span>
  {ticks.map(time=><span key={time} className="ws-timeline-tick" style={{left:at(time)}}>{monthName.format(time)}</span>)}
  {days.map(({date,rows})=>{const label=`${rows.length>1?`${rows.length} matches, starting with ${rows[0].title}`:rows[0].title}, ${formatDate(date)}`;
   return <button type="button" key={date} className={`ws-dot ws-dot-${fitLevel(Math.max(...rows.map(row=>row.score)))}`} data-count={rows.length>1?rows.length:undefined}
    style={{left:at(Date.parse(date))}} aria-label={label} title={label} onClick={()=>onOpen(rows[0])}/>;})}
 </div>;
}

function Amounts({matches,target,onEdit}:{matches:Match[];target:Profile["raiseTarget"];onEdit:()=>void}){
 const stated=matches.filter(match=>match.amount&&match.kind!=="Perks");
 const {amounts}=resultOverview(stated,new Date(0).toISOString());
 // Start with the founder's own currency, then the one most listings use.
 const currencies=amounts.toSorted((a,b)=>Number(b.currency===target?.currency)-Number(a.currency===target?.currency)||b.count-a.count);
 const main=currencies[0];
 if(!main)return <><p className="ws-figure-big">None stated</p><p>These listings don’t publish an amount, so the official pages are the place to check.</p></>;
 const rows=stated.filter(match=>match.currency===main.currency).toSorted((a,b)=>b.amount!-a.amount!);
 const goal=target?.currency===main.currency?target.amount:null,enough=goal?rows.filter(match=>match.amount!>=goal).length:0;
 const max=Math.max(main.max,goal??0);
 return <>
  <p className="ws-figure-big">{main.min===main.max?shortMoney(main.max,main.currency):<>{shortMoney(main.min,main.currency)} to {shortMoney(main.max,main.currency)}</>}</p>
  <p>{goal?`${enough||"None"} of these ${rows.length} could cover the ${shortMoney(goal,main.currency)} you want to raise on ${enough===1?"its":"their"} own.`:`The most you could get from one, across ${plural(rows.length,"listing")} in ${main.currency}.`}</p>
  <ul className="ws-bars">{rows.slice(0,5).map(match=><li key={match.id}><span>{match.title}</span><strong>{shortMoney(match.amount!,match.currency)}</strong><i style={{width:`${Math.max(1,match.amount!/max*100)}%`}}/></li>)}
   {goal&&<li className="ws-goal"><span>Your target</span><strong>{shortMoney(goal,main.currency)}</strong><i style={{width:`${goal/max*100}%`}}/></li>}</ul>
  {rows.length>5&&<p className="meta">Showing the 5 largest.</p>}
  {currencies.length>1&&<p className="meta">Also {currencies.slice(1).map(row=>`${row.count} in ${row.currency}, up to ${shortMoney(row.max,row.currency)}`).join("; ")}.</p>}
  {!target&&<button type="button" className="ws-link" onClick={onEdit}>Add how much you want to raise</button>}
 </>;
}

export function Insights({matches,locked,profile,now,onOpen,onEdit}:{matches:Match[];locked:number;profile:Profile;now:string;onOpen:(match:Match)=>void;onEdit:()=>void}){
 const [all,setAll]=useState(false);
 const strong=matches.filter(match=>fitLevel(match.score)==="strong").length,possible=matches.filter(match=>fitLevel(match.score)==="possible").length;
 const weak=weakestSignal(matches,profile.stage),pick=startWith(matches,now),dates=dateGroups(matches,now),costs=byCost(matches);
 const stated=matches.filter(match=>match.amount).length;
 const rows=matches.toSorted((a,b)=>b.score-a.score),shown=all?rows:rows.slice(0,8);
 if(!pick)return <div className="panel ws-empty"><h2>No numbers yet</h2><p>Once a search finds matches, you’ll see how well they fit, when they close and what they pay.</p><button type="button" className="primary" onClick={onEdit}>Edit details</button></div>;
 const pickDate=dateFigure(pick,now),pickAmount=amountFigure(pick);
 return <div className="ws-insights">
  <section className="ws-takeaway">
   <h2>{strong===matches.length&&strong>1?`All ${strong} matches are a strong fit.`:strong?`${strong} of ${matches.length} ${matches.length===1?"match is":"matches are"} a strong fit.`:possible?`No strong fits yet, but ${plural(possible,"possible one")}.`:"Nothing here is a clear fit yet."}</h2>
   {weak&&<p>{weakText[weak.key](weak.confirmed,matches.length)}{weak.key==="field"&&<> <button type="button" className="ws-link" onClick={onEdit}>Edit details</button></>}</p>}
   {locked>0&&<p className="meta">These numbers cover the {matches.length} matches on your plan. {locked} more {locked===1?"isn’t":"aren’t"} counted.</p>}
   <button type="button" className="ws-pick" onClick={()=>onOpen(pick)}>
    <span>Look at this one first</span><strong>{pick.title}</strong>
    <span>{[`${fitLabels[fitLevel(pick.score)]}, ${pick.score} of 100`,pickDate.known?pickDate.value+(pickDate.note?` (${pickDate.note})`:""):null,pickAmount.known?`up to ${pickAmount.value}`:null].filter(Boolean).join(" · ")}</span>
   </button>
  </section>

  <section className="panel"><h2>How each match fits</h2>
   <p className="meta">A check means the listing confirms it. A dash means it doesn’t say.</p>
   <table className="ws-matrix"><thead><tr><th scope="col">Match</th><th scope="col">Fit</th>{keys.map(key=><th scope="col" key={key}>{signalNames[key]}</th>)}</tr></thead>
    <tbody>{shown.map(match=><tr key={match.id}><th scope="row"><button type="button" onClick={()=>onOpen(match)}>{match.title}</button></th>
     <td><div className="ws-matrix-fit"><strong>{match.score}</strong><FitMeter score={match.score}/></div></td>
     {fitSignals(match,profile.stage).map(signal=><td key={signal.key} title={signal.text}><SignalMark state={signal.state}/></td>)}</tr>)}</tbody>
   </table>
   {rows.length>8&&<button type="button" className="secondary" onClick={()=>setAll(!all)}>{all?"Show fewer":`Show all ${rows.length}`}</button>}
  </section>

  <section className="panel"><h2>When they close</h2>
   {dates.dated.length>0?<><Timeline matches={dates.dated} now={now} onOpen={onOpen}/>
    <ol className="ws-dates">{dates.dated.slice(0,4).map(match=>{const left=daysLeft(match.deadline!,now);return <li key={match.id}><time dateTime={match.deadline!}>{formatDate(match.deadline!)}</time><button type="button" onClick={()=>onOpen(match)}>{match.title}</button><span>{listingStatus(match,now)==="Forthcoming"?"Not open yet":left==="today"?"Due today":left}</span></li>;})}</ol></>:
    <p>None of these publish a closing date.</p>}
   <p className="meta">{[dates.anytime.length?`${dates.anytime.length} ${dates.anytime.length===1?"is":"are"} open any time`:null,dates.unknown.length?`${dates.unknown.length} ${dates.unknown.length===1?"has its date":"have their dates"} on the official page`:null].filter(Boolean).join(", ")}{(dates.anytime.length||dates.unknown.length)?".":""}</p>
  </section>

  <div className="ws-pair">
   <section className="panel"><h2>What it costs you</h2>
    <div className="ws-split" aria-hidden="true">{costs.map(group=><i key={group.key} className={`ws-split-${group.key}`} style={{flexGrow:group.matches.length}}/>)}</div>
    <ul className="ws-costs">{costs.map(group=><li key={group.key}><i className={`ws-split-${group.key}`} aria-hidden="true"/><div><strong>{group.name}</strong><span>{group.note}</span></div><b>{group.matches.length}</b></li>)}</ul>
   </section>
   <section className="panel"><h2>Published amounts</h2>
    <Amounts matches={matches} target={profile.raiseTarget} onEdit={onEdit}/>
    <p className="meta">{stated} of {matches.length} state an amount.</p>
   </section>
  </div>
 </div>;
}
