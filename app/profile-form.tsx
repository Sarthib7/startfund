"use client";
import { useState, type FormEvent } from "react";
import { kinds, regions, selectProfileRegion, type Profile } from "../lib/domain";
import { countryName, countryOptions } from "../lib/countries";
import { needNames } from "../lib/match-copy";

const needHints={Grant:"Money you don’t pay back",Tender:"Sell to governments",Accelerator:"Programs with mentors, often with funding",
 VC:"Money in exchange for shares",Perks:"Free tools and cloud credits",Growth:"Loans and other public support"} as const;
export const stages=[["Idea","Just an idea"],["Pre-seed","Building the first version"],["Seed","First customers or first funding"],["Growth","Growing"],["Not sure","Not sure"]] as const;
const sectors=["AI and software","Climate tech","Clean energy","Health","Biotech","Education","Fintech","Food and agriculture","Manufacturing","Mobility","Open source","Security","Consumer apps","E-commerce"];
const codes=(value:string)=>value.toUpperCase().split(/[\s,]+/).filter(Boolean);

export function ProfileForm({initial,pending,error,submitLabel,note,onSubmit}:{initial:Profile;pending:boolean;error:string;submitLabel:string;note?:string;onSubmit:(profile:Profile)=>void}){
 const [profile,setProfile]=useState(initial);
 const [teamCountries,setTeamCountries]=useState(initial.developerCountries??[]);
 const [teamRegions,setTeamRegions]=useState(initial.developerSubdivisions?.join(", ")??"");
 const [currency,setCurrency]=useState<NonNullable<Profile["raiseTarget"]>["currency"]>(initial.raiseTarget?.currency??"USD");
 const [needsError,setNeedsError]=useState(false);
 const set=(change:Partial<Profile>)=>setProfile(current=>({...current,...change}));
 const automatic=selectProfileRegion(profile);
 function submit(event:FormEvent){
  event.preventDefault();
  if(!profile.needs.length){setNeedsError(true);return;}
  onSubmit({...(profile.regionExplicit?profile:automatic),developerCountries:teamCountries,developerSubdivisions:codes(teamRegions)});
 }
 return <form className="ws-form" onSubmit={submit}>
  <label>Startup or product name<input required maxLength={80} autoComplete="organization" value={profile.name} onChange={e=>set({name:e.target.value})}/></label>
  <label>What are you building, and for whom?<textarea required rows={3} maxLength={400} value={profile.description} onChange={e=>set({description:e.target.value})}/>
   <small>Plain words work best. Matches are based on this text and your field.</small></label>
  <div className="ws-cols">
   <label>Field<input required maxLength={80} list="ws-sectors" placeholder="e.g. Climate tech" value={profile.sector} onChange={e=>set({sector:e.target.value})}/></label>
   <datalist id="ws-sectors">{sectors.map(name=><option key={name} value={name}/>)}</datalist>
   <label>Stage<select value={profile.stage} onChange={e=>set({stage:e.target.value as Profile["stage"]})}>{stages.map(([value,label])=><option key={value} value={value}>{label}{value==="Pre-seed"||value==="Seed"?` (${value.toLowerCase()})`:""}</option>)}</select></label>
  </div>
  <label>Where are you based?<select value={profile.companyCountry??""} onChange={e=>{
    const companyCountry=e.target.value||undefined;
    // A new country makes an old state and a hand-picked region wrong, so both start again.
    setProfile(current=>selectProfileRegion({...current,companyCountry,companySubdivision:undefined}));
   }}><option value="">{profile.region!=="Other"&&!profile.companyCountry?`${regions[profile.region!]} (choose a country to be exact)`:"Choose a country"}</option>{countryOptions.map(({code,name})=><option key={code} value={code}>{name}</option>)}</select>
   <small>Many grants are only open to certain countries.</small></label>
  <fieldset><legend>What are you looking for?</legend>
   <div className="ws-needs">{kinds.map(kind=><label key={kind}><input type="checkbox" checked={profile.needs.includes(kind)} onChange={e=>{
     setNeedsError(false);set({needs:e.target.checked?[...profile.needs,kind]:profile.needs.filter(need=>need!==kind)});
    }}/><span><strong>{needNames[kind]}</strong><small>{needHints[kind]}</small></span></label>)}</div>
   {needsError&&<p className="error" role="alert">Choose at least one kind of funding.</p>}
  </fieldset>
  {/biotech|medical|health/i.test(profile.sector)&&<fieldset><legend>US health grants (NIH)</legend>
   <label className="ws-check"><input type="checkbox" checked={profile.priorNihAward===true} onChange={e=>set({priorNihAward:e.target.checked})}/>We already received an NIH SBIR or STTR award</label>
   <label className="ws-check"><input type="checkbox" checked={profile.plansClinicalTrial===true} onChange={e=>set({plansClinicalTrial:e.target.checked})}/>We plan to run a clinical trial</label>
  </fieldset>}
  <details><summary>Add more details for better matches</summary><div className="ws-form">
   <div className="ws-cols">
    <label>Progress so far<select value={profile.traction??""} onChange={e=>set({traction:(e.target.value||undefined) as Profile["traction"]})}><option value="">Prefer not to say</option>{["Prototype","Pilot or users","Revenue"].map(value=><option key={value}>{value}</option>)}</select></label>
    <label>People on the team<input type="number" inputMode="numeric" min={1} max={100000} step={1} value={profile.teamSize??""} onChange={e=>set({teamSize:e.target.value?Number(e.target.value):undefined})}/></label>
    <label>How much do you want to raise?<input type="number" inputMode="decimal" min={0.01} max={1000000000} step="0.01" value={profile.raiseTarget?.amount??""} onChange={e=>set({raiseTarget:e.target.value?{amount:Number(e.target.value),currency}:undefined})}/></label>
    <label>Currency<select value={currency} onChange={e=>{const next=e.target.value as typeof currency;setCurrency(next);if(profile.raiseTarget)set({raiseTarget:{...profile.raiseTarget,currency:next}});}}>{["USD","EUR","GBP","INR","AUD","SGD","HKD"].map(value=><option key={value}>{value}</option>)}</select></label>
   </div>
   <label>Other countries your team works from<select value="" disabled={teamCountries.length>=8} onChange={e=>{const code=e.target.value;if(code)setTeamCountries(list=>[...list,code]);}}><option value="">{teamCountries.length>=8?"Up to 8 countries":"Add a country"}</option>{countryOptions.filter(({code})=>!teamCountries.includes(code)).map(({code,name})=><option key={code} value={code}>{name}</option>)}</select></label>
   {teamCountries.length>0&&<ul className="ws-tags">{teamCountries.map(code=><li key={code}><button type="button" onClick={()=>setTeamCountries(list=>list.filter(item=>item!==code))} aria-label={`Remove ${countryName(code)}`}>{countryName(code)} <span aria-hidden="true">×</span></button></li>)}</ul>}
   <div className="ws-cols">
    <label>Your state or region code<input maxLength={6} pattern="[A-Za-z]{2}-[A-Za-z0-9]{1,3}" placeholder={`e.g. ${profile.companyCountry==="GB"?"GB-SCT":profile.companyCountry==="DE"?"DE-BE":"US-CA"}`} value={profile.companySubdivision??""} onChange={e=>set({companySubdivision:e.target.value.toUpperCase()||undefined})}/><small>Finds state and regional programs.</small></label>
    <label>Team region codes<input maxLength={64} placeholder="e.g. GB-SCT, IN-KA" value={teamRegions} onChange={e=>setTeamRegions(e.target.value)}/></label>
   </div>
   <label>Search programs in<select value={profile.regionExplicit?profile.region:""} onChange={e=>setProfile(current=>selectProfileRegion(current,(e.target.value||undefined) as Profile["region"]|undefined))}><option value="">Automatic ({regions[automatic.region!]})</option>{Object.entries(regions).map(([code,label])=><option value={code} key={code}>{label}</option>)}</select></label>
  </div></details>
  {error&&<p className="error" role="alert">{error}</p>}
  <div className="ws-form-end"><button className="primary" disabled={pending}>{pending?"Checking official sources…":submitLabel}</button>{note&&<p className="meta">{note}</p>}</div>
 </form>;
}

export type LookupResult={profile:Profile}|{message:string};
export async function readWebsite(company:string):Promise<LookupResult>{
 try{
  const response=await fetch("/api/assistant",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"analyze_company",company})});
  const data=await response.json();
  if(data.profile)return {profile:data.profile};
  return {message:response.status===429&&data.error?data.error:"We couldn’t read that website. Check the address, or fill in the details yourself."};
 }catch{return {message:"We couldn’t reach that website. Try again, or fill in the details yourself."};}
}
