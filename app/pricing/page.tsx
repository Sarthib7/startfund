import Link from "next/link";
import {ArrowRight,Check} from "lucide-react";
import {BrandMark} from "../brand-mark";
import {billingConfig} from "../../lib/billing-state";
import {analysisLimit,freeVisibleOpportunities,paidPrices,plans} from "../../lib/plans";
import {BillingControls} from "./billing-controls";
import {PlanCheckoutButton} from "./plan-checkout-button";
import {Badge} from "../../components/ui/badge";
import {Button} from "../../components/ui/button";
import {Card,CardContent,CardDescription,CardFooter,CardHeader,CardTitle} from "../../components/ui/card";

export const metadata={title:"Pricing — Startfund"};
export const dynamic="force-dynamic";

function FeatureList({items}:{items:string[]}){
 return <ul className="grid gap-3 text-sm text-slate-600">{items.map(item=><li key={item} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-700"/><span>{item}</span></li>)}</ul>;
}

export default function Pricing(){
 const freeFeatures=[
  "One personalized scan",
  `Preview up to ${freeVisibleOpportunities()} listings per scan or Explore search`,
  `${plans.Free.draft} template drafts per day`,
  `${analysisLimit("Free")} lifetime AI ${analysisLimit("Free")===1?"trial":"trials"}, plus any invite credits`,
 ];
 const proFeatures=[
  "Full Explore and scan visibility",
  `${plans.Pro.scan} scans and ${plans.Pro.draft} drafts per day`,
  `${analysisLimit("Pro")} AI analyses per calendar month`,
  "AI outreach drafts when enabled",
  "Saved profiles and API access",
 ];
 const premiumFeatures=[
  "Everything in Pro",
  `${analysisLimit("Premium")} AI analyses per calendar month`,
  "Weekly newsletter and scheduled funding alerts",
  "Category-specific funding delivery",
 ];
 return <div className="min-h-screen bg-slate-50 text-slate-950">
  <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
   <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-slate-950 no-underline"><BrandMark size={24}/> Startfund</Link>
   <nav className="flex items-center gap-2">
    <Button asChild variant="ghost" size="sm"><Link href="/catalog">Catalog</Link></Button>
    <Button asChild variant="outline" size="sm"><Link href="/login?next=%2Fpricing">Sign in</Link></Button>
   </nav>
  </header>
  <main className="mx-auto w-full max-w-6xl px-5 pb-20">
   <section className="mx-auto max-w-3xl pb-12 pt-14 text-center">
    <Badge variant="secondary" className="mb-5">Pricing</Badge>
    <h1 className="text-balance text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">Start free. Upgrade when funding becomes a pipeline.</h1>
    <p className="mx-auto mt-5 max-w-2xl text-pretty text-lg leading-8 text-slate-600">Your first scan is free. Paid plans unlock full results, continued scans, alerts, and funding monitoring.</p>
   </section>
   <section className="grid gap-5 lg:grid-cols-3" aria-label="Startfund plans">
    <Card className="flex flex-col border-slate-200 bg-white">
     <CardHeader>
      <div className="mb-4 flex items-center justify-between"><CardTitle className="text-xl">Free</CardTitle><Badge variant="outline">Start here</Badge></div>
      <div className="flex items-baseline gap-1"><span className="text-4xl font-semibold tracking-tight">$0</span><span className="text-sm text-slate-500">/ month</span></div>
      <CardDescription>Prove that Startfund can find relevant funding.</CardDescription>
     </CardHeader>
     <CardContent className="flex-1"><FeatureList items={freeFeatures}/></CardContent>
     <CardFooter><Button asChild variant="outline" className="w-full"><Link href="/app">Start free scan</Link></Button></CardFooter>
    </Card>
    <Card className="flex flex-col border-slate-950 bg-white shadow-md">
     <CardHeader>
      <div className="mb-4 flex items-center justify-between"><CardTitle className="text-xl">Pro</CardTitle><Badge>Most useful</Badge></div>
      <div className="flex items-baseline gap-1"><span className="text-4xl font-semibold tracking-tight">${paidPrices.Pro}</span><span className="text-sm text-slate-500">/ month</span></div>
      <CardDescription>Keep scanning and unlock the complete shortlist.</CardDescription>
     </CardHeader>
     <CardContent className="flex-1"><FeatureList items={proFeatures}/></CardContent>
     <CardFooter><PlanCheckoutButton plan="Pro"/></CardFooter>
    </Card>
    <Card className="relative flex flex-col overflow-hidden border-emerald-900 bg-emerald-950 text-white shadow-lg">
     <div className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-emerald-400/20 to-transparent"/>
     <CardHeader className="relative">
      <div className="mb-4 flex items-center justify-between"><CardTitle className="text-xl text-white">Premium</CardTitle><Badge className="bg-emerald-300 text-emerald-950 hover:bg-emerald-300">Best signal</Badge></div>
      <div className="flex items-baseline gap-1"><span className="text-4xl font-semibold tracking-tight">${paidPrices.Premium}</span><span className="text-sm text-emerald-100">/ month</span></div>
      <CardDescription className="text-emerald-100">Monitor new funding movement before it becomes obvious.</CardDescription>
     </CardHeader>
     <CardContent className="relative flex-1"><ul className="grid gap-3 text-sm text-emerald-50">{premiumFeatures.map(item=><li key={item} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-emerald-300"/><span>{item}</span></li>)}</ul></CardContent>
     <CardFooter className="relative"><PlanCheckoutButton plan="Premium" className="bg-white text-slate-950 hover:bg-emerald-50"/></CardFooter>
    </Card>
   </section>
   <section className="mx-auto mt-8 max-w-3xl">
    <Card className="border-slate-200 bg-white">
     <CardHeader><CardTitle className="text-lg">Billing</CardTitle><CardDescription>Manage your subscription, API key, and account billing state.</CardDescription></CardHeader>
     <CardContent>{billingConfig()?<BillingControls/>:<p className="text-sm text-slate-600">Stripe test billing is not configured locally. Add the test keys to finish checkout setup.</p>}</CardContent>
    </Card>
    <div className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-500">
     <span>Need funding evidence first?</span><Link href="/catalog" className="inline-flex items-center gap-1 font-medium text-slate-900">Browse the catalog <ArrowRight className="size-3"/></Link>
    </div>
   </section>
  </main>
 </div>;
}
