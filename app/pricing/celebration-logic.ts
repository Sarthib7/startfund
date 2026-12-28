import type {Plan} from "../../lib/plans";

export type CelebrationStatus={enabled:boolean;signedIn:boolean;pro:boolean;plan:Plan};

export function isPaidPlanActive(status:CelebrationStatus|undefined){
 return Boolean(status?.enabled&&status.signedIn&&status.pro&&(status.plan==="Pro"||status.plan==="Premium"));
}

// A celebration belongs to the checkout session that was just confirmed. It fires once, only when
// that confirmation is followed by an active paid plan, and never on a plain refresh.
export function shouldCelebrate({confirmedSession,celebratedSession,status}:{confirmedSession:string|null;celebratedSession:string|null;status:CelebrationStatus|undefined}){
 if(!confirmedSession||confirmedSession===celebratedSession)return false;
 return isPaidPlanActive(status);
}
