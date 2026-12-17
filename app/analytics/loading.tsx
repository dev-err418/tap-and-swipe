import { DashboardHeading } from "@/components/analytics/DashboardHeading";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowRight } from "lucide-react";
import { milestones } from "@/lib/product-pulse";

export default function Loading() {
  return <main className="pulse" aria-busy="true">
    <DashboardHeading tool="product"/>
    <div className="pp-page-progress" role="status" aria-label="Loading Product pulse"/>
    <div aria-hidden="true" className="pp-frame pp-overview">
      <div className="pp-controls">
        <Skeleton className="pp-period-placeholder"/>
        <Skeleton className="h-8 w-24 max-sm:w-[30%]"/>
        <Skeleton className="h-8 w-24 max-sm:w-[30%]"/>
        <Skeleton className="h-[34px] w-28 max-sm:w-[32%]"/>
        <Skeleton className="pp-meta h-[18px] w-44"/>
      </div>
      <div className="pp-grid">
        {["In progress now", ...Object.values(milestones)].map((title,i) =>
          <Card key={title} className="pp-card gap-0 py-0 shadow-none ring-0">
            <div className={i === 0 ? "pp-card-placeholder pp-now" : "pp-card-placeholder"}>
              <span className="pp-line">{title}</span>
              <div className="pp-total-placeholder"><Skeleton className="h-7 w-12 max-sm:h-6"/></div>
              {i === 0 ? <>
                <Skeleton className="pp-stack"/>
                {[70,104,144,82].map(width => <div key={width} className="pp-line justify-between">
                  <Skeleton style={{width}} className="h-2.5 max-w-[80%]"/>
                  <Skeleton className="h-2.5 w-4"/>
                </div>)}
              </> : <div className="pp-chart gap-1">
                {[28,54,39,14].map(height =>
                  <Skeleton key={height} style={{height}} className="flex-1 rounded-b-none rounded-t-sm"/>)}
              </div>}
            </div>
          </Card>)}
      </div>
    </div>
    <Card aria-hidden="true" className="pp-frame pp-register gap-0 py-0">
      <div className="pp-controls">
        <Skeleton className="h-[34px] w-full max-w-[400px]"/>
        <Skeleton className="pp-meta h-[18px] w-24 max-sm:h-[15px]"/>
      </div>
      <div className="pp-list">
        {Array.from({length:9}, (_,i) =>
          <div key={i} className="pp-skeleton-row">
            <ArrowRight size={16}/>
            <div className="flex h-6 min-w-0 items-center gap-2">
              <Skeleton className="m-0.5 size-5 shrink-0 rounded-full border-[3px] border-foreground/10 bg-transparent"/>
              <Skeleton style={{width:[170,135,150][i%3]}} className="h-3"/>
            </div>
            <div className="pp-platform"><Skeleton className="size-3"/><Skeleton className="h-3 w-9"/></div>
            <Skeleton className="pp-goal h-3 w-16 max-w-full"/>
            <Skeleton className="pp-phase h-3 w-32 max-w-full max-sm:w-24"/>
            <Skeleton className="pp-eta h-3 w-14"/>
            <Skeleton className="h-3 w-11 justify-self-end"/>
          </div>)}
      </div>
    </Card>
  </main>;
}
