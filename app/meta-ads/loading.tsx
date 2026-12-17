import { DashboardHeading } from "@/components/analytics/DashboardHeading";
import { AdsSkeleton } from "@/components/analytics/meta-ads/AdsSkeleton";
import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <main className="pulse">
      <DashboardHeading tool="meta-ads" />
      <div className="ads-controls">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-8 w-48" />
      </div>
      <AdsSkeleton />
    </main>
  );
}
