import { ContentStudio } from "@/components/analytics/ContentStudio";
import { notFound, redirect } from "next/navigation";
import { DashboardHeading } from "@/components/analytics/DashboardHeading";
import { getPulseViewer } from "@/lib/analytics-session";

export const metadata = {
  title: { absolute: "Versy · Content studio" },
  description: "Versy Content studio",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://analytics.versyapp.com/content" },
  openGraph: null, twitter: null, manifest: null, icons: { icon: "/community-icons/versy.png", apple: "/community-icons/versy.png" },
};
export const dynamic = "force-dynamic";

export default async function ContentPage() {
  const access = await getPulseViewer();
  if (!access) redirect("https://analytics.versyapp.com/login?tool=content");
  if (!access.canManage) notFound();

  return <main className="pulse">
    <DashboardHeading tool="content"/>
    <ContentStudio today={new Intl.DateTimeFormat("en-CA",{timeZone:"Europe/Paris"}).format(new Date())}/>
  </main>;
}
