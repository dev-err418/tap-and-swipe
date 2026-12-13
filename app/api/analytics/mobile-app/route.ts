import { NextRequest, NextResponse } from "next/server";
import { getAnalyticsViewer } from "@/lib/analytics-session";
import { canAccessAnalyticsApp } from "@/lib/analytics-access";
import { getMobileAppById, type MobileAppAnalytics } from "@/lib/mobile-app-analytics";
import { getVersyWidgetGuideReport } from "@/lib/versy-widget-guide-experiment-queries";
import { getVersyReleaseReport } from "@/lib/versy-release-experiment-queries";
import { versyAnalyticsPlatform } from "@/lib/versy-analytics-platform";

export const dynamic = "force-dynamic";

const APP_IDS = new Set<MobileAppAnalytics["id"]>(["glow", "poky", "versy"]);

/** Detailed experiments and paywalls use each app’s minimum first-install version cohort. */
export async function GET(request: NextRequest) {
  const access = await getAnalyticsViewer();
  if (!access) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const appId = request.nextUrl.searchParams.get("appId")?.trim() ?? "";
  if (!APP_IDS.has(appId as MobileAppAnalytics["id"])) {
    return NextResponse.json({ error: "Invalid appId" }, { status: 400 });
  }
  if (!canAccessAnalyticsApp(access, appId)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const platform = versyAnalyticsPlatform(request.nextUrl.searchParams.get("platform"));
    const [app, releaseExperiments, widgetGuideExperiment] = await Promise.all([
      getMobileAppById("month", appId as MobileAppAnalytics["id"], { platform }),
      appId === "versy" && platform === "ios" ? getVersyReleaseReport() : null,
      appId === "versy" && platform === "ios" ? getVersyWidgetGuideReport() : null,
    ]);
    return NextResponse.json({
      snapshotUpdatedAt: app.snapshotUpdatedAt,
      experiments: app.experiments,
      ...(releaseExperiments ? { releaseExperiments } : {}),
      ...(widgetGuideExperiment ? { widgetGuideExperiment } : {}),
      countries: app.countries,
      nativePaywalls: app.nativePaywalls ?? null,
      journalPractice: app.journalPractice ?? null,
      onboardingExperience: app.onboardingExperience ?? null,
      yearlyPriceComparison: app.yearlyPriceComparison ?? null,
      versyPaywallComparison: app.versyPaywallComparison ?? null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const log = process.env.NODE_ENV === "development" ? console.warn : console.error;
    log("tap_and_swipe.mobile_app_experiments_failed", {
      appId,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ error: "App experiments failed to load" }, { status: 500 });
  }
}
