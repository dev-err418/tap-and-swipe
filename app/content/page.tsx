import { notFound, redirect } from "next/navigation";
import { DashboardTools } from "@/components/analytics/DashboardTools";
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
    <header className="pp-heading">
      <h1 id="content-studio" className="scroll-mt-6" tabIndex={-1}>Content studio</h1>
      <DashboardTools current="content"/>
    </header>
  </main>;
}
