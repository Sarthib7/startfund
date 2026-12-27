import { kinds,type Profile } from "./domain";
export const blankProfile:Profile={name:"",description:"",stage:"Not sure",region:"Other",regionExplicit:false,sector:"",needs:[...kinds]};
