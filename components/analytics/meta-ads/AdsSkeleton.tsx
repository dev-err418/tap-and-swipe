import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AdsSkeleton({ controls }: { controls?: React.ReactNode }) {
  return (
    <div aria-busy="true">
      <div className="pp-page-progress" role="status" aria-label="Loading Meta spend and Superwall installs" />
      <div className="pp-frame pp-overview">
        <div className="pp-controls">
          {controls ?? (
            <>
              <Skeleton className="h-[34px] w-56" />
              <Skeleton className="h-8 w-48" />
            </>
          )}
          <Skeleton className="pp-meta h-[18px] w-52" />
        </div>
        <div className="pp-grid" aria-hidden="true">
          {["ROAS", "DAU", "Paid D7 retention", "APPU"].map((label) => (
            <Card key={label} className="pp-card gap-0 py-0 shadow-none ring-0">
              <div className="pp-card-placeholder">
                <span className="pp-line">{label}</span>
                <div className="pp-total-placeholder">
                  <Skeleton className="h-7 w-20" />
                </div>
                <Skeleton className="h-4 w-24" />
                <div className="pp-chart gap-1">
                  {[26, 42, 18, 53, 32, 28, 47].map((h) => (
                    <Skeleton key={h} style={{ height: h }} className="flex-1 rounded-b-none rounded-t-sm" />
                  ))}
                </div>
              </div>
            </Card>
          ))}
        </div>
      </div>
      {["By country", "Daily ROAS", "Daily breakdown"].map((label, i) => (
        <Card key={label} aria-hidden="true" className="pp-frame pp-register gap-0 py-0">
          <div className="pp-controls">
            <b>{label}</b>
            <Skeleton className="pp-meta h-4 w-24" />
          </div>
          <div className="pp-list space-y-3">
            {Array.from({ length: [4, 5, 8][i] }, (_, j) => (
              <Skeleton key={j} className="h-7" />
            ))}
          </div>
        </Card>
      ))}
    </div>
  );
}
