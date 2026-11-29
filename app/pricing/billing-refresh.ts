export function shouldRetryBillingStatus(flow:"checkout"|"portal"|null,status:{enabled:boolean;pro:boolean}|undefined,checks:number){
 if(checks>=15)return false;
 if(flow==="portal")return !status||status.enabled&&status.pro;
 return flow==="checkout"&&status?.enabled===true&&!status.pro;
}
