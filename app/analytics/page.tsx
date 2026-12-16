import { notFound, redirect } from "next/navigation";
import ProductPulse from "@/components/analytics/ProductPulse";
import { getAnalyticsViewer } from "@/lib/analytics-session";
import { labRuns } from "@/lib/versy-lab";

export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: {
  searchParams: Promise<{ platform?: string }>;
}) {
  const access = await getAnalyticsViewer();
  if (!access) redirect("/login?redirect=analytics");
  if (!access.canManage) notFound();

  const { platform } = await searchParams;
  const scope = platform === "ios" ? "iOS" : platform === "android" ? "Android" : "Everyone";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return <main><ProductPulse key={scope} runs={labRuns} today={today} initialScope={scope} /></main>;
}
