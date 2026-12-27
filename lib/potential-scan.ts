import type {Profile,Radar} from "./domain";
import {projectFunders} from "./funders";
import {funderOffers} from "./offers";
import {potential} from "./potential";

// Worked out when it is read and never saved, because deadlines pass and amounts change after a search.
// Call it with every match, before a plan hides some: the total is the same on every plan.
export async function withPotential<T extends Radar>(radar:T,profile:Profile,now=Date.now()):Promise<T>{
 const [funders,offers]=await Promise.all([projectFunders(),funderOffers()]);
 return {...radar,potential:potential({profile,matches:radar.matches,funders,offers,now})};
}
