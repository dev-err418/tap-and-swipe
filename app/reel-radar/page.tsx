import { ReelRadar } from "@/components/analytics/ReelRadar";
import { notFound, redirect } from "next/navigation";
import { DashboardHeading } from "@/components/analytics/DashboardHeading";
import { readBenchmarks } from "@/lib/versy-content/proceeds";
import { getPulseViewer } from "@/lib/analytics-session";

export const metadata = {
  title: { absolute: "Versy · Reel radar" },
  description: "Versy Reel radar",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://analytics.versyapp.com/reel-radar" },
  openGraph: null,
  twitter: null,
  manifest: null,
  icons: { icon: "/community-icons/versy.png", apple: "/community-icons/versy.png" },
};
export const dynamic = "force-dynamic";

export default async function ReelRadarPage() {
  const access = await getPulseViewer();
  if (!access) redirect("https://analytics.versyapp.com/login?tool=reel-radar");
  if (!access.canManage) notFound();

  return (
    <main className="pulse">
      <DashboardHeading tool="reel-radar" />
      <ReelRadar
        benchmarks={await readBenchmarks()}
        today={new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date())}
      />
    </main>
  );
}
