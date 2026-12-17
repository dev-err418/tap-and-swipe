import { DashboardHeading } from "@/components/analytics/DashboardHeading";
import { AdsSkeleton } from "@/components/analytics/meta-ads/AdsSkeleton";

export default function Loading() {
  return (
    <main className="pulse">
      <DashboardHeading tool="meta-ads" />
      <AdsSkeleton />
    </main>
  );
}
