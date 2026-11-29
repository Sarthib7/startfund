const pro={scan:50,draft:30,lookup:100,assistant:200,agent:200,agent_updates:500,share:50,submission:10,checkout:5,auth:5} as const;
export const plans={
 Free:{scan:5,draft:3,lookup:10,assistant:20,agent:20,agent_updates:0,share:10,submission:3,checkout:5,auth:5},
 Pro:pro,
 Premium:pro,
} as const;
export const paidPrices={Pro:9,Premium:19} as const;
export type PaidPlan=keyof typeof paidPrices;
export type Plan=keyof typeof plans;
