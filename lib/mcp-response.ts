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

export function shortCatalog(data:ReturnType<typeof visibleCatalog>){
 return {...data,opportunities:data.opportunities.map(shortListing),
  // These signal fields drive alert delivery inside the app.
  signals:data.signals.map(({topicText:_topic,deliveryDeadline:_deadline,deliveryClosed:_closed,...signal})=>signal)};
}
