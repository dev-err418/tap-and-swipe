import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return <main className="pulse" aria-busy="true">
    <header className="pp-heading">
      <div>
        <h2>Product pulse</h2>
        <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
      </div>
      <Skeleton className="h-9 w-28 max-sm:w-20"/>
    </header>
    <span className="sr-only" role="status">Loading experiments…</span>
    <div aria-hidden="true" className="pp-frame pp-overview">
      <div className="pp-controls">{[300,100,98,108].map(width =>
        <Skeleton key={width} style={{width}} className="h-[34px] max-w-full"/>)}
        <Skeleton className="pp-meta h-4 w-40"/>
      </div>
      <div className="pp-grid">{Array.from({length:4}, (_,i) =>
        <Card key={i} className="pp-card gap-0 p-5 shadow-none ring-0 max-sm:p-3">
          <Skeleton className="h-3 w-24"/><Skeleton className="mt-3 h-9 w-14 max-sm:mt-2 max-sm:h-7"/>
          {i === 0 ? <div className="mt-auto grid gap-2 max-sm:gap-1.5">
            <Skeleton className="my-1 h-2"/>
            {[70,104,144,82].map(width => <div key={width} className="flex justify-between">
              <Skeleton style={{width}} className="h-3 max-w-[82%]"/><Skeleton className="h-3 w-4"/>
            </div>)}
          </div> :
            <div className="pp-chart gap-1">{[28,54,39,14].map(height => <Skeleton key={height} style={{height}} className="flex-1"/>)}</div>}
        </Card>)}</div>
    </div>
    <Card aria-hidden="true" className="pp-frame pp-register gap-0 py-0">
      <div className="pp-controls"><Skeleton className="h-[34px] w-full max-w-sm"/><Skeleton className="pp-meta h-4 w-24"/></div>
      <div className="pp-list">{Array.from({length:9}, (_,i) =>
        <div key={i} className="pp-skeleton-row">
          <Skeleton className="h-2 w-2"/>
          <div className="flex h-6 items-center gap-2">
            <Skeleton className="m-0.5 size-5 bg-transparent shrink-0 rounded-full border-[3px] border-foreground/10"/>
            <Skeleton style={{width:[170,135,150][i%3]}} className="h-3 max-w-[75%]"/>
          </div>
          <div className="pp-platform"><Skeleton className="size-3"/><Skeleton className="h-3 w-9"/></div>
          <Skeleton className="pp-goal h-3 w-16"/>
          <Skeleton className="pp-phase h-3 w-32 max-w-full max-sm:w-24"/>
          <Skeleton className="pp-eta h-3 w-14"/>
          <Skeleton className="h-3 w-11 justify-self-end"/>
        </div>)}</div>
    </Card>
  </main>;
}
