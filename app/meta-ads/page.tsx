import { notFound, redirect } from "next/navigation";
import { MetaAds } from "@/components/analytics/meta-ads/MetaAds";
import { savedMetaAds } from "@/lib/meta-ads/server";
import { getPulseViewer } from "@/lib/analytics-session";

export const metadata = {
  title: { absolute: "Versy · Meta ads" },
  description: "Versy Meta ads",
  robots: { index: false, follow: false },
  alternates: { canonical: "https://analytics.versyapp.com/meta-ads" },
  openGraph: null,
  twitter: null,
  manifest: null,
  icons: { icon: "/community-icons/versy.png", apple: "/community-icons/versy.png" },
};
export const dynamic = "force-dynamic";

export default async function MetaAdsPage() {
  const access = await getPulseViewer();
  if (!access) redirect("https://analytics.versyapp.com/login?tool=meta-ads");
  if (!access.canManage) notFound();

  return (
    <main className="pulse">
      <MetaAds initial={await savedMetaAds()} />
    </main>
  );
}
