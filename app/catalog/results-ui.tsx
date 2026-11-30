const utcDateTime=new Intl.DateTimeFormat("en",{dateStyle:"medium",timeStyle:"long",timeZone:"UTC"});

export function ExploreDate({value}:{value:string}){
 const timestamp=value.includes("T")?Date.parse(value):NaN;
 return <time dateTime={value}>{Number.isFinite(timestamp)?utcDateTime.format(timestamp):value}</time>;
}
