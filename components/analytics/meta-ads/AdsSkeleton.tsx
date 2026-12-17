import { Skeleton } from "@/components/ui/skeleton";

export function AdsSkeleton() {
  return (
    <div aria-busy="true">
      <div className="pp-page-progress" role="status" aria-label="Loading Meta spend and Superwall installs" />
      <div aria-hidden="true">
        <div className="ads-heading">
          <h2>Blended performance</h2>
        </div>
        <div className="pp-frame ads-metrics">
          {["ROAS", "DAU", "Paid D7 retention", "APPU"].map((label) => (
            <div key={label}>
              {label}
              <Skeleton className="my-2 h-7 w-20" />
              <Skeleton className="h-4 w-24" />
            </div>
          ))}
        </div>
        {["By country", "Daily ROAS", "Daily breakdown"].map((label, i) => (
          <div key={label}>
            <div className="ads-heading">
              <h2>{label}</h2>
            </div>
            <div className="pp-frame space-y-3 p-3">
              {Array.from({ length: [4, 5, 8][i] }, (_, j) => (
                <Skeleton key={j} className="h-7" />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
