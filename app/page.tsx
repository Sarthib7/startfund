import Link from "next/link";
import {ArrowRight,Bell,Check,Lock,Search,Sparkles} from "lucide-react";
import {BrandMark} from "./brand-mark";
import {programIconPaths} from "./program-icons";
import {catalogSnapshot,programMarkLabel} from "../lib/catalog-metrics";
import {categoryKeys,categoryLabels} from "../lib/categories";
import {Badge} from "../components/ui/badge";
import {Button} from "../components/ui/button";
import {Card,CardContent,CardDescription,CardHeader,CardTitle} from "../components/ui/card";

export const dynamic="force-dynamic";

const exampleMatches=[
 {kind:"Grant",title:"NSF Seed Fund",fit:91,tags:"AI · Climate"},
 {kind:"Accelerator",title:"Elemental Impact",fit:91,tags:"Climate"},
 {kind:"Investor",title:"Lowercarbon Capital",fit:85,tags:"Climate"},
];
const steps=[
 {icon:Search,title:"Scan real sources",body:"Check tracked grants, tenders, investors, accelerators, and startup programs with source links intact."},
 {icon:Sparkles,title:"Rank by fit",body:"Use your company profile and funding categories to surface relevant opportunities before deadlines."},
 {icon:Bell,title:"Keep monitoring",body:"Continue scans with Pro. Add alerts and funder movement with Premium."},
];

function Mark({mark,copy=false}:{mark:{id:string;title:string};copy?:boolean}){
 const iconKey=Object.keys(programIconPaths).find(key=>mark.title.toLowerCase().includes(key.toLowerCase()));
 return <span aria-hidden={copy||undefined} title={mark.title}>
  {iconKey?<svg viewBox="0 0 24 24" aria-hidden="true"><path d={programIconPaths[iconKey]}/></svg>:<i>{mark.title[0]}</i>}
  <em>{programMarkLabel(mark.title)}</em>
 </span>;
}

export default async function Landing(){
 const asOf=new Date().toISOString();
 const {metrics,marks}=await catalogSnapshot(asOf);
 const investors=Math.max(metrics.investors,metrics.funderInvestors??0);
 const accelerators=Math.max(metrics.accelerators,metrics.funderAccelerators??0);
 const marqueeMarks=[...marks].sort((a,b)=>{
  const icon=(mark:typeof marks[number])=>Object.keys(programIconPaths).some(key=>mark.title.toLowerCase().includes(key.toLowerCase()))?1:0;
  return icon(b)-icon(a)||a.title.localeCompare(b.title);
 }).slice(0,20);
 const stats=[
  {label:"Active now",value:metrics.active},
  {label:"Grants",value:metrics.grants},
  {label:"Investors",value:investors},
  {label:"Accelerators",value:accelerators},
 ];
 return <div className="min-h-screen bg-white text-slate-950">
  <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/90 backdrop-blur">
   <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5">
    <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-slate-950 no-underline"><BrandMark size={24}/> Startfund</Link>
    <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex" aria-label="Primary">
     <a href="#product" className="no-underline hover:text-slate-950">Product</a>
     <a href="#categories" className="no-underline hover:text-slate-950">Categories</a>
     <Link href="/pricing" className="no-underline hover:text-slate-950">Pricing</Link>
    </nav>
    <div className="flex items-center gap-2">
     <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex"><Link href="/login?next=%2Fapp">Sign in</Link></Button>
     <Button asChild size="sm"><Link href="/login?next=%2Fapp">Start free scan</Link></Button>
    </div>
   </div>
  </header>
  <main>
   <section className="mx-auto grid w-full max-w-6xl gap-12 px-5 pb-16 pt-14 lg:grid-cols-[1.02fr_.98fr] lg:items-center lg:pb-20 lg:pt-20">
    <div>
     <Badge variant="secondary" className="mb-6"><span className="mr-1.5 inline-block size-1.5 rounded-full bg-emerald-600"/> Free first scan</Badge>
     <h1 className="max-w-3xl text-balance text-5xl font-semibold tracking-[-0.04em] text-slate-950 sm:text-6xl lg:text-7xl">Find the funding your startup is missing.</h1>
     <p className="mt-6 max-w-xl text-pretty text-lg leading-8 text-slate-600">Startfund scans public funding sources, ranks what fits your company, and prepares the first outreach. Your first personalized scan is free.</p>
     <div className="mt-8 flex flex-col gap-3 sm:flex-row">
      <Button asChild size="lg"><Link href="/login?next=%2Fapp">Start free scan <ArrowRight/></Link></Button>
      <Button asChild variant="outline" size="lg"><Link href="/catalog">Explore catalog</Link></Button>
     </div>
     <div className="mt-8 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
      <span className="flex items-center gap-1.5"><Check className="size-4 text-emerald-700"/> Source-backed results</span>
      <span className="flex items-center gap-1.5"><Check className="size-4 text-emerald-700"/> No password needed</span>
      <span className="flex items-center gap-1.5"><Check className="size-4 text-emerald-700"/> Fit reasons included</span>
     </div>
    </div>
    <Card className="overflow-hidden border-slate-200 bg-slate-950 text-white shadow-xl" id="product">
     <CardHeader className="border-b border-white/10 pb-4">
      <div className="flex items-center justify-between gap-4">
       <div><CardDescription className="text-slate-400">Climate AI startup · example scan</CardDescription><CardTitle className="mt-1 text-xl text-white">Ranked funding matches</CardTitle></div>
       <Badge className="bg-emerald-300 text-emerald-950 hover:bg-emerald-300">Example</Badge>
      </div>
     </CardHeader>
     <CardContent className="grid gap-3 p-4">
      {exampleMatches.map(match=><article key={match.title} className="flex items-center justify-between gap-4 rounded-lg border border-white/10 bg-white/[.06] p-4">
       <div className="min-w-0"><p className="text-xs font-medium uppercase tracking-wide text-slate-400">{match.kind}</p><h3 className="mt-1 truncate font-medium text-white">{match.title}</h3><p className="mt-1 text-sm text-slate-400">{match.tags}</p></div>
       <div className="rounded-md bg-emerald-300/15 px-2.5 py-1.5 text-sm font-semibold text-emerald-200">{match.fit}%</div>
      </article>)}
      <article className="flex items-center justify-between gap-4 rounded-lg border border-dashed border-white/15 bg-white/[.03] p-4">
       <div><p className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-slate-400"><Lock className="size-3"/> Locked</p><h3 className="mt-1 font-medium text-white">11 more matches in this scan</h3><p className="mt-1 text-sm text-slate-400">Full results, continued scans, and alerts</p></div>
       <Badge variant="outline" className="border-white/20 text-white">Pro</Badge>
      </article>
     </CardContent>
    </Card>
   </section>
   <section className="border-y border-slate-200 bg-slate-50" aria-label="Tracked venture and program names">
    <div className="logo-marquee"><div>{marqueeMarks.map(mark=><Mark key={mark.id} mark={mark}/>)}{marqueeMarks.map(mark=><Mark key={mark.id+"-copy"} mark={mark} copy/>)}</div></div>
   </section>
   <section className="mx-auto w-full max-w-6xl px-5 py-12">
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
     {stats.map(stat=><Card key={stat.label} className="border-slate-200 bg-white shadow-none"><CardContent className="p-5"><p className="text-sm font-medium text-slate-500">{stat.label}</p><p className="mt-2 text-3xl font-semibold tracking-tight text-slate-950">{stat.value}</p></CardContent></Card>)}
    </div>
    <p className="mt-4 text-sm leading-6 text-slate-500">{metrics.total} tracked rows across {metrics.tenders} tenders, {metrics.programs} startup programs, and {metrics.outreachRoutes} outreach routes. Newest tracked row {metrics.updatedAt?new Date(metrics.updatedAt).toISOString().slice(0,10):"pending"}.</p>
   </section>
   <section className="border-t border-slate-200 bg-slate-50/70" id="categories">
    <div className="mx-auto grid w-full max-w-6xl gap-8 px-5 py-16 lg:grid-cols-[.8fr_1.2fr] lg:items-start">
     <div><Badge variant="outline">Funding categories</Badge><h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">Match by what you build, not by keyword noise.</h2><p className="mt-4 max-w-lg text-pretty leading-7 text-slate-600">Categories guide scan queries and ranking when official source text supports the match. They are signals, not eligibility decisions.</p></div>
     <div className="flex flex-wrap gap-2 lg:justify-end">{categoryKeys.map(category=><span key={category} className="rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-sm">{categoryLabels[category]}</span>)}</div>
    </div>
   </section>
   <section className="mx-auto w-full max-w-6xl px-5 py-16">
    <div className="max-w-2xl"><Badge variant="outline">How it works</Badge><h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl">One scan. Clear next steps.</h2></div>
    <div className="mt-8 grid gap-4 md:grid-cols-3">{steps.map((step,index)=>{const Icon=step.icon;return <Card key={step.title} className="border-slate-200 bg-white shadow-none"><CardContent className="p-6"><div className="mb-8 flex items-center justify-between"><span className="grid size-10 place-items-center rounded-lg bg-slate-100 text-slate-800"><Icon className="size-5"/></span><span className="text-sm font-medium text-slate-400">0{index+1}</span></div><h3 className="font-semibold text-slate-950">{step.title}</h3><p className="mt-2 text-sm leading-6 text-slate-600">{step.body}</p></CardContent></Card>;})}</div>
   </section>
   <section className="mx-auto w-full max-w-6xl px-5 pb-16">
    <div className="overflow-hidden rounded-2xl bg-slate-950 px-6 py-12 text-white sm:px-10 lg:px-14">
     <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center">
      <div><Badge className="bg-emerald-300 text-emerald-950 hover:bg-emerald-300">Free first scan</Badge><h2 className="mt-4 text-balance text-3xl font-semibold tracking-tight sm:text-4xl">Create your account and see what fits.</h2><p className="mt-4 max-w-2xl text-pretty leading-7 text-slate-300">Use your email to sign in. Your first personalized scan is free. Paid plans unlock continued scans, full results, alerts, and monitoring.</p></div>
      <Button asChild size="lg" className="bg-white text-slate-950 hover:bg-slate-100"><Link href="/login?next=%2Fapp">Start free scan <ArrowRight/></Link></Button>
     </div>
    </div>
   </section>
  </main>
  <footer className="border-t border-slate-200">
   <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-5 py-8 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between"><span>Startfund</span><span>Source-backed funding intelligence for builders.</span></div>
  </footer>
 </div>;
}
