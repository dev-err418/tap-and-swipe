import { notFound, redirect } from "next/navigation";
import ProductPulse from "@/components/analytics/ProductPulse";
import { getPulseViewer } from "@/lib/analytics-session";
import { savedLabReports } from "@/lib/versy-lab-snapshots";
import { labRuns } from "@/lib/versy-lab";

export const metadata = {
  title: {absolute:"Versy · Product pulse"}, description:"Versy experiment dashboard",
  robots:{index:false,follow:false}, alternates:{canonical:"https://analytics.versyapp.com/"},
  openGraph:null, twitter:null, manifest:null, icons:{icon:"/community-icons/versy.png",apple:"/community-icons/versy.png"},
};
export const dynamic = "force-dynamic";

export default async function AnalyticsPage({ searchParams }: {
  searchParams: Promise<{ platform?: string }>;
}) {
  const access = await getPulseViewer();
  if (!access) redirect("https://analytics.versyapp.com/login");
  if (!access.canManage) notFound();

  const { platform } = await searchParams;
  const scope = platform === "ios" ? "iOS" : platform === "android" ? "Android" : "Everyone";
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return <main><ProductPulse key={scope} runs={labRuns} today={today} initialScope={scope} initialReports={await savedLabReports()} /></main>;
}
