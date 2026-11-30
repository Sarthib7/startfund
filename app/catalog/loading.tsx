export default function LoadingExplore(){
 return <main className="shell explore-loading" aria-busy="true" aria-label="Loading funding listings">
  <div className="hero"><p className="eyebrow">FUNDING DIRECTORY</p><h1>Explore funding<span>.</span></h1></div>
  <div className="panel explore-search" aria-hidden="true"><i/><i/></div>
  <p className="muted" role="status">Loading funding listings…</p>
  <div className="explore-grid" aria-hidden="true">{[0,1,2].map(index=><div key={index} className="panel explore-card"><i/><i/><i/></div>)}</div>
 </main>;
}
