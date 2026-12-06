import type { TrackRecord } from "../lib/track-record";

const money=(amount:number,currency:string)=>new Intl.NumberFormat("en",{style:"currency",currency,currencyDisplay:"code",
 maximumFractionDigits:2}).format(amount);

function Citations({citations}:{citations:NonNullable<TrackRecord["recency"]>["citations"]}){
 return <ul className="track-record-sources">{citations.map(({source,url,asOf,label},i)=><li key={i}>
  <a href={url} target="_blank" rel="noreferrer">{label?`${source} · ${label}`:source} ↗</a> · as of <time dateTime={asOf}>{asOf}</time>
 </li>)}</ul>;
}

export function TrackRecordCard({record}:{record:TrackRecord}){
 const {coverage,capitalDeployed,awardCount,investmentCount,outcomes,recency,commitments}=record;
 return <details className={record.deployments?.length||recency?.basis==="source-as-of"?"track-record track-record-detailed":"track-record"}>
  <summary><strong>Track record</strong><span>{record.score==null?"Insufficient evidence":`Deployment evidence score ${record.score}/100`}</span></summary>
  <p className="track-record-note">{record.band
   ? `Evidence band ${Math.round(record.band.low)}–${Math.round(record.band.high)}; not a fit or success score.`
   : "No score."} {coverage.records
   ? `${coverage.records} sampled ${coverage.records===1?"record":"records"} · ${coverage.datedRecords} dated${coverage.window?` · ${coverage.window.from} to ${coverage.window.to}`:""}.`
   : "No linked activity records."} Samples are not lifetime totals.</p>
  {!!coverage.citations?.length&&<details><summary>Sample sources</summary><Citations citations={coverage.citations}/></details>}
  <dl className="track-record-metrics">
   <div className={capitalDeployed?"track-record-wide":undefined}><dt>Capital deployed</dt><dd>{capitalDeployed?.map((m,i)=><div key={i}><span className="track-record-amount">{money(m.value.amount,m.value.currency)}</span>{m.basis&&` · ${m.basis}`}<Citations citations={m.citations}/></div>)??"Unknown"}</dd></div>
   <div><dt>Observed awards</dt><dd>{awardCount?<>{awardCount.value} · {awardCount.basis??"in sample"}<Citations citations={awardCount.citations}/></>:"Unknown"}</dd></div>
   <div><dt>Investments</dt><dd>{investmentCount?<>{investmentCount.value} in sample<Citations citations={investmentCount.citations}/></>:"Unknown"}</dd></div>
   <div className={outcomes?"track-record-wide":undefined}><dt>Portfolio outcomes</dt><dd>{outcomes?.map((m,i)=><div key={i}>{m.value}<Citations citations={m.citations}/></div>)??"Unknown"}</dd></div>
   <div className="track-record-recency"><dt>{recency?.basis==="version-first-fetched"?"Evidence version first fetched":recency?.basis==="source-as-of"?"Latest published evidence date":"Latest recorded evidence fetch"}</dt><dd>{recency?<><time dateTime={recency.value}>{recency.value}</time><Citations citations={recency.citations}/></>:"Unknown"}</dd></div>
  </dl>
  {!!commitments?.length&&<details><summary>Published obligations and commitments ({commitments.length})</summary>
   <ul className="track-record-sources">{commitments.map((m,i)=><li key={i}>
    {money(m.value.amount,m.value.currency)} · {m.basis}<Citations citations={m.citations}/>
   </li>)}</ul>
  </details>}
 </details>;
}
