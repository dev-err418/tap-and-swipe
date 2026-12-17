import { DashboardHeading } from "@/components/analytics/DashboardHeading";

export default function Loading() {
  return <main className="pulse" aria-busy="true">
    <DashboardHeading tool="content"/>
    <div className="pp-page-progress" role="status" aria-label="Loading Content studio"/>
  </main>;
}
