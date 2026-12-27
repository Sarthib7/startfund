import type { Potential } from "./potential";
import type { visibleCatalog } from "./visibility";

const descriptionLimit=400;
export const fromMcp=(request:Request)=>request.headers.get("x-startfund-client")==="mcp";

// An agent pays for every token of a tool result. Listings keep their source
// url, where the full text is.
export function shortListing<T extends {description?:string}>(row:T):T{
 const text=row.description;
 if(!text||text.length<=descriptionLimit)return row;
 return {...row,description:text.slice(0,descriptionLimit).replace(/\s+\S*$/,"")+"…"};
}

// `count` still says how many were left out.
export const shortPotential=(potential:Potential):Potential=>
 ({...potential,notCounted:{...potential.notCounted,items:potential.notCounted.items.slice(0,5)}});

export function shortCatalog(data:ReturnType<typeof visibleCatalog>){
 return {...data,opportunities:data.opportunities.map(shortListing),
  // These signal fields drive alert delivery inside the app.
  signals:data.signals.map(({topicText:_topic,deliveryDeadline:_deadline,deliveryClosed:_closed,...signal})=>signal)};
}

// Names the fields to fix. The issues hold paths and rules, never the values sent.
export function invalidInput(request:Request,error:string,issues:readonly {path:PropertyKey[];message:string}[]=[]){
 const detail=fromMcp(request)?issues.slice(0,4).map(({path,message})=>`${path.join(".")||"input"}: ${message}`).join("; "):"";
 return Response.json({error:detail?`${error} ${detail}`:error},{status:400});
}
export const publicUrl=(path:string,request:Request)=>
 (URL.parse(path,process.env.RADAR_PUBLIC_ORIGIN||process.env.BETTER_AUTH_URL||"")??new URL(path,request.url)).href;
