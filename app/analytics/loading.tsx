export default function Loading() {
  return <main className="pulse" aria-busy="true">
    <h2>Product pulse</h2>
    <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
    <span className="sr-only" role="status">Loading experiments…</span>
    <div aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="pp-controls">{[280,92,90,98,148].map((width,i) => <i key={i} style={{width}} className="pp-placeholder h-8 max-w-full"/>)}</div>
      <div className="pp-grid">{Array.from({length:4}, (_,i) =>
        <div key={i} className="pp-card">
          <i className="pp-placeholder h-3 w-24"/><i className="pp-placeholder mt-3 h-9 w-14"/>
          {i === 0 ? <div className="mt-auto grid gap-2.5">
            <i className="pp-placeholder h-3 w-44 max-w-full"/>
            <i className="pp-placeholder my-1 h-2.5"/>
            {[70,104,144,82].map(width => <div key={width} className="flex justify-between">
              <i style={{width}} className="pp-placeholder h-3"/><i className="pp-placeholder h-3 w-4"/>
            </div>)}
          </div> :
            <div className="pp-chart gap-1">{[28,54,39,14].map(height => <i key={height} style={{height}} className="pp-placeholder flex-1"/>)}</div>}
        </div>)}</div>
      <div className="pp-controls"><i className="pp-placeholder h-8 w-full max-w-lg"/><i className="pp-placeholder h-4 w-40"/></div>
      <div className="pp-register">{Array.from({length:9}, (_,i) =>
        <div key={i} className="pp-skeleton-row">
          <i className="pp-placeholder h-2 w-2"/>
          <span className="flex h-6 items-center gap-2">
            <i className="m-0.5 size-5 shrink-0 rounded-full border-[3px] border-white/10"/>
            <i style={{width:[170,135,150][i%3]}} className="pp-placeholder h-3 max-w-[75%]"/>
          </span>
          <span className="pp-platform"><i className="pp-placeholder size-3"/><i className="pp-placeholder h-3 w-9"/></span>
          <span className="pp-goal pp-placeholder h-3 w-16"/>
          <span className="pp-phase pp-placeholder h-3 w-32 max-w-full"/>
          <span className="pp-eta pp-placeholder h-3 w-14"/>
          <span className="pp-placeholder h-3 w-11 justify-self-end"/>
        </div>)}</div>
    </div>
  </main>;
}
