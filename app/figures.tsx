import type { Figure } from "../lib/match-copy";

// Amount and deadline in fixed columns, so a list can be compared from top to bottom.
export function Figures({amount,date}:{amount:Figure;date:Figure}){
 return <dl className="ws-figures">{([["Amount",amount],["Deadline",date]] as const).map(([name,{value,note,known,soon}])=>
  <div key={name}><dt>{name}</dt><dd className={known?undefined:"ws-unknown"}>{value}{note&&<small className={soon?"ws-soon":undefined}>{note}</small>}</dd></div>)}</dl>;
}
