import Link from "next/link";

const utcDateTime=new Intl.DateTimeFormat("en",{dateStyle:"medium",timeStyle:"long",timeZone:"UTC"});

export function ExploreDate({value}:{value:string}){
 const timestamp=value.includes("T")?Date.parse(value):NaN;
 return <time dateTime={value}>{Number.isFinite(timestamp)?utcDateTime.format(timestamp):value}</time>;
}

export function ExploreEmpty({firstPageHref}:{firstPageHref?:string}){
 return <div className="panel explore-empty">
  <h3>{firstPageHref?"No listings on this page":"No matching opportunities"}</h3>
  <p>Try a broader keyword, another region, or remove a deadline or amount filter.</p>
  <Link className="secondary" href={firstPageHref??"/catalog"}>{firstPageHref?"Back to first page":"Browse all funding"}</Link>
 </div>;
}
