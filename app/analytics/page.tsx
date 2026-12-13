import { VersyWidgetGuideExperimentCard } from "@/components/analytics/VersyWidgetGuideExperimentCard";
import { VersyAnalyticsChecks } from "@/components/analytics/VersyAnalyticsChecks";
import { getVersyWidgetGuideReport } from "@/lib/versy-widget-guide-experiment-queries";
import VersyReleaseExperimentsPanel from "@/components/analytics/VersyReleaseExperimentsPanel";
import { versyExperimentHistory } from "@/lib/versy-experiment-history";
import { getVersyIOSJourneyRuns, getVersyReleaseReport } from "@/lib/versy-release-experiment-queries";
import { getVersyMetaRoas } from "@/lib/versy-meta-roas-server";
import RealizedAppu from "@/components/analytics/RealizedAppu";
import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Command,
} from "lucide-react";
import { getAnalyticsViewer } from "@/lib/analytics-session";
import { canAccessAnalyticsPage, type AnalyticsAccess, type AnalyticsAppId } from "@/lib/analytics-access";
import {
  getAppSprintFunnelAnalytics,
  type AppSprintFunnelAnalytics,
} from "@/lib/appsprint-funnel";
import { getPostbackFunnelAnalytics } from "@/lib/postback-funnel";
import { getGrewItFunnelAnalytics } from "@/lib/grew-it-funnel";
import { getCommunityFunnelAnalytics } from "@/lib/community-funnel";
import {
  getMobileAppSummary,
  getMobileAppById,
  getSousouAnalytics,
  type MobileAppAnalytics,
} from "@/lib/mobile-app-analytics";
import VersyProductPanel from "@/components/analytics/VersyProductPanel";
import AppOverviewPanel from "@/components/analytics/AppOverviewPanel";
import type { CountryBreakdownData } from "@/components/analytics/DeferredCountryBreakdown";
import AnalyticsPeriodSelect from "@/components/analytics/AnalyticsPeriodSelect";
import { AnalyticsDirectorySkeleton, AppCardSkeleton, AppTotalsSkeleton, WebsiteCardSkeleton, WebsiteTotalsSkeleton } from "@/components/analytics/AnalyticsDirectorySkeleton";
import { AnalyticsDetailSkeleton } from "@/components/analytics/AnalyticsDetailSkeleton";
import DeadProjectsDisclosure from "@/components/analytics/DeadProjectsDisclosure";
import {
  formatCompactRevenue,
  ProjectExperimentBadge,
  WebsiteFavicon,
  WebsiteMiniChart,
  WebsiteSummaryCard,
  type WebsiteTrendPoint,
} from "@/components/analytics/website-summary-card";
import { DASHBOARD_SURFACE_CLASS } from "@/components/analytics/dashboard-surface";
import { VERSY_ANALYTICS_PLATFORM_LABELS, versyAnalyticsPlatformFilter, type VersyAnalyticsPlatform } from "@/lib/versy-analytics-platform";
import AppSprintFunnelPanel from "@/components/analytics/AppSprintFunnelPanel";
import LicensesModal from "@/components/aso-debug/LicensesModal";
import ProxyAnalyticsPanel from "@/components/aso-debug/ProxyAnalyticsPanel";
import ProxyHealthPanel from "@/components/aso-debug/ProxyHealthPanel";
import LicenseUsagePanel from "@/components/aso-debug/LicenseUsagePanel";
import FeedbackPanel from "@/components/aso-debug/FeedbackPanel";
import TrialAbusePanel from "@/components/aso-debug/TrialAbusePanel";
import { activeABTestCount } from "@/lib/app-experiment-map";
import { activeWebsiteABTestCount } from "@/lib/website-ab-tests";
import { SOUSOU_ANALYTICS_APP } from "@/lib/sousou-analytics";
import { SousouAnalyticsPanel, SousouIcon, sousouAnalyticsStatus, sousouCompletionRate } from "@/components/analytics/SousouAnalyticsPanel";

export const dynamic = "force-dynamic";

type Period = "day" | "yesterday" | "3days" | "week" | "month" | "all";
type Tab = "analytics" | "appsprint";
type WebsiteSite = "appsprint" | "postback" | "grewit" | "community";
type AppId = MobileAppAnalytics["id"];

const APP_PERIOD_LABELS: Record<Period, string> = {
  day: "Today",
  yesterday: "Yesterday",
  "3days": "Last 3 days",
  week: "Last 7 days",
  month: "Last 30 days",
  all: "All time",
};

const PERIOD_SUMMARY_LABELS: Record<Period, string> = {
  day: "today",
  yesterday: "yesterday",
  "3days": "in the last 3 days",
  week: "last week",
  month: "last month",
  all: "across all time",
};

const APP_DAY_FORMATTER = new Intl.DateTimeFormat("en-US", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const APP_REFRESH_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZoneName: "short",
});

type WebsiteMetricsRow = {
  visitors: number;
  revenue_cents: number;
};

function normalizeTab(value: string | undefined): Tab {
  // Keep old bookmarked ?tab=aso links working after the rename.
  return value === "appsprint" || value === "aso" ? "appsprint" : "analytics";
}

function normalizePeriod(value: string | undefined): Period {
  return value === "day" ||
    value === "yesterday" ||
    value === "3days" ||
    value === "month" ||
    value === "all"
    ? value
    : "week";
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; tab?: string; site?: string; app?: string; platform?: string }>;
}) {
  const access = await getAnalyticsViewer();
  if (!access) redirect("/login?redirect=analytics");
  const params = await searchParams;
  if (!canAccessAnalyticsPage(access, params)) notFound();
  const tab = normalizeTab(params.tab);

  if (tab === "appsprint") {
    return <AppSprintOperations />;
  }

  const period = normalizePeriod(params.period);
  const detailApp =
    params.app === "poky" || params.app === "glow" || params.app === "versy" || params.app === "sousou"
      ? params.app
      : null;
  const platform = detailApp === "versy" ? versyAnalyticsPlatformFilter(params.platform) : "ios";
  const detailSite =
    params.site === "appsprint" ||
    params.site === "postback" ||
    params.site === "grewit" ||
    params.site === "community"
      ? params.site
      : null;

  const viewKey = detailApp ? `app:${detailApp}` : detailSite ? `site:${detailSite}` : "directory";

  return (
    <main className="min-h-screen px-4 py-6 text-foreground sm:px-6 sm:py-8">
      <div className="mx-auto w-full min-w-0 max-w-6xl">
        {detailApp === "versy" && platform !== "android" && <VersyAnalyticsChecks asOf={new Date().getTime()} />}
        {platform === "both" ? (
          <VersyBothAnalytics key={period} period={period} />
        ) : (
          <Suspense key={`${viewKey}:${period}:${platform}`} fallback={
            detailApp ? (
              <AnalyticsDetailSkeleton period={period} app={detailApp} platform={platform} />
            ) : detailSite ? (
              <AnalyticsDetailSkeleton period={period} site={detailSite} />
            ) : (
              <div className="space-y-12">
                <div className="flex justify-end">
                  <AnalyticsPeriodSelect period={period} />
                </div>
                <AnalyticsDirectorySkeleton periodLabel={PERIOD_SUMMARY_LABELS[period]} access={access} />
              </div>
            )
          }>
            {detailApp === "sousou" ? (
              <SousouDetail period={period} />
            ) : detailApp ? (
              <AppDetail period={period} appId={detailApp} platform={platform} />
            ) : detailSite ? (
              <WebsiteDetail period={period} site={detailSite} />
            ) : (
              <WebsiteDirectory period={period} access={access} />
            )}
          </Suspense>
        )}
      </div>
      {access.canManage ? (
        <Link
          href="/analytics?tab=appsprint"
          aria-label="AppSprint"
          title="AppSprint"
          className="fixed right-4 bottom-4 z-50 inline-flex size-10 items-center justify-center rounded-full bg-card text-muted-foreground transition-colors hover:text-foreground"
        >
          <Command className="size-4" />
        </Link>
      ) : null}
    </main>
  );
}

function WebsiteDirectory({
  period,
  access,
}: {
  period: Period;
  access: AnalyticsAccess;
}) {
  return (
    <div className="space-y-12">
      <div className="flex justify-end">
        <AnalyticsPeriodSelect period={period} />
      </div>
      <AppDirectory period={period} access={access} />
      {access.canManage ? <LiveWebsiteDirectory period={period} /> : null}
    </div>
  );
}

const funnelInflight = new Map<string, Promise<AppSprintFunnelAnalytics | null>>();

function loadWebsiteFunnel(period: Period, site: "appsprint" | "community") {
  const key = `${site}:${period}`;
  const pending = funnelInflight.get(key);
  if (pending) return pending;
  const promise = (site === "appsprint" ? getAppSprintFunnelAnalytics(period) : getCommunityFunnelAnalytics(period))
    .finally(() => funnelInflight.delete(key));
  funnelInflight.set(key, promise);
  return promise;
}



function AppDirectory({ period, access }: { period: Period; access: AnalyticsAccess }) {
  const periodLabel = PERIOD_SUMMARY_LABELS[period];
  return (
    <section className="space-y-6">
      <Suspense fallback={<AppTotalsSkeleton periodLabel={periodLabel} name={access.name} />}>
        <AppTotals period={period} access={access} />
      </Suspense>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {access.appIds.map((id) => (
          <Suspense key={id} fallback={<AppCardSkeleton id={id} />}>
            <AppDirectoryCard period={period} id={id} />
          </Suspense>
        ))}
      </div>
    </section>
  );
}

async function AppTotals({ period, access }: { period: Period; access: AnalyticsAccess }) {
  const apps = (await Promise.all(access.appIds.filter((id) => id !== "sousou").map((id) => getMobileAppSummary(period, id))))
    .filter((app) => app !== null);
  if (apps.length === 0) return null;
  const downloads = apps.reduce((sum, app) => sum + app.downloads, 0);
  const revenueCents = apps.reduce((sum, app) => sum + app.revenueCents, 0);
  return (
    <p className="min-w-0 text-lg text-muted-foreground sm:text-xl">
      Hey {access.name}, you got{" "}
      <strong className="font-semibold text-foreground">{formatNumber(downloads)} downloads</strong>
      {" "}and{" "}
      <strong className="font-semibold text-foreground">{formatRevenue(revenueCents)}</strong>
      {" "}proceeds {PERIOD_SUMMARY_LABELS[period]}.
    </p>
  );
}

async function AppDirectoryCard({ period, id }: { period: Period; id: AnalyticsAppId }) {
  if (id === "sousou") {
    const report = await getSousouAnalytics(period);
    const status = sousouAnalyticsStatus(report);
    return (
      <Link href={buildAnalyticsUrl({ period, app: id })}
        className={`relative block p-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40 ${DASHBOARD_SURFACE_CLASS}`}>
        <div className="flex items-center gap-3">
          <SousouIcon size={24} />
          <h2 className="truncate text-xl font-semibold tracking-tight">{SOUSOU_ANALYTICS_APP.name}</h2>
        </div>
        <p className="mt-5 text-sm text-muted-foreground">
          {status ?? <><strong className="block text-2xl tabular-nums text-foreground">{sousouCompletionRate(report.onboarding)}</strong> Onboarding completion</>}
        </p>
      </Link>
    );
  }
  const app = await getMobileAppSummary(period, id);
  if (!app) return null;
  return <MobileAppCard app={app} period={period} />;
}

function LiveWebsiteDirectory({ period }: { period: Period }) {
  const periodLabel = PERIOD_SUMMARY_LABELS[period];
  return (
    <section className="space-y-6">
      <Suspense fallback={<WebsiteTotalsSkeleton periodLabel={periodLabel} />}>
        <WebsiteTotals period={period} />
      </Suspense>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Suspense fallback={<WebsiteCardSkeleton domain="appsprint.app" />}>
          <WebsiteDirectoryCard period={period} site="appsprint" domain="appsprint.app" />
        </Suspense>
        <Suspense fallback={<WebsiteCardSkeleton domain="community" />}>
          <WebsiteDirectoryCard period={period} site="community" domain="community" />
        </Suspense>
      </div>
      <DeadProjectsDisclosure period={period} />
    </section>
  );
}

async function WebsiteTotals({ period }: { period: Period }) {
  const sites = await Promise.all([
    loadWebsiteFunnel(period, "appsprint"),
    loadWebsiteFunnel(period, "community"),
  ]);
  const cards = [
    sites[0] ? websiteData("appsprint", "appsprint.app", sites[0]) : null,
    sites[1] ? websiteData("community", "community", sites[1]) : null,
  ].filter((site) => site !== null);
  if (cards.length === 0) {
    return <p className="text-lg text-muted-foreground sm:text-xl">Website analytics could not be loaded.</p>;
  }
  const visitors = cards.reduce((sum, site) => sum + site.metrics.visitors, 0);
  const revenueCents = cards.reduce((sum, site) => sum + site.metrics.revenue_cents, 0);
  return (
    <p className="min-w-0 text-lg text-muted-foreground sm:text-xl">
      Hey Arthur, you got{" "}
      <strong className="font-semibold text-foreground">{formatNumber(visitors)} visitors</strong>
      {" "}and made{" "}
      <strong className="font-semibold text-foreground">{formatRevenue(revenueCents)}</strong>{" "}
      {PERIOD_SUMMARY_LABELS[period]}.
    </p>
  );
}

async function WebsiteDirectoryCard({
  period,
  site,
  domain,
}: {
  period: Period;
  site: "appsprint" | "community";
  domain: string;
}) {
  const analytics = await loadWebsiteFunnel(period, site);
  if (!analytics) return null;
  return <WebsiteSummaryCard period={period} {...websiteData(site, domain, analytics)} />;
}

function websiteData(
  site: WebsiteSite,
  domain: string,
  analytics: AppSprintFunnelAnalytics,
) {
  const daily = analytics.daily.filter((row) => row.surface === "aso");
  const interval = analytics.interval?.filter((row) => row.surface === "aso") ?? [];
  const metrics: WebsiteMetricsRow = {
    visitors: analytics.totals.asoVisits,
    revenue_cents: daily.reduce((sum, row) => sum + row.revenue, 0) * 100,
  };
  const trend: WebsiteTrendPoint[] = interval.length > 0
    ? interval.map((row) => ({
        bucket: new Date(row.bucket),
        visitors: row.visits,
        revenue: row.revenue,
      }))
    : daily.map((row) => ({
        bucket: new Date(`${row.date}T00:00:00Z`),
        visitors: row.visits,
        revenue: row.revenue,
      }));
  return { site, domain, metrics, trend, activeTests: activeWebsiteABTestCount(analytics, site !== "appsprint") };
}

function MobileAppCard({ app, period }: { app: MobileAppAnalytics; period: Period }) {
  const activeTests = activeABTestCount(app.id);
  const appu = app.downloads > 0 ? app.revenueCents / 100 / app.downloads : null;
  const points: WebsiteTrendPoint[] = app.trend.map((point) => ({
    bucket: point.bucket,
    visitors: point.downloads,
    revenue: point.revenue,
  }));

  return (
    <Link
      href={buildAnalyticsUrl({ period, app: app.id })}
      className={`relative block cursor-pointer overflow-hidden p-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground/40 ${DASHBOARD_SURFACE_CLASS}`}
    >
      <div className="pointer-events-none select-none">
        <ProjectExperimentBadge count={activeTests} />
        <div className="flex items-center gap-3 pr-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={app.iconUrl}
            alt=""
            width={24}
            height={24}
            className="size-6 shrink-0 rounded-md"
          />
          <h2 className="truncate text-xl font-semibold tracking-tight">{app.name}</h2>
        </div>

        <WebsiteMiniChart points={points} ariaLabel="New user trend line and proceeds bars" />

        <p className="text-base text-muted-foreground">
          <strong className="font-bold text-foreground">{formatCompactRevenue(app.revenueCents)}</strong>{" "}
          proceeds
          <span className="mx-2 text-muted-foreground">•</span>
          <strong className="font-bold text-foreground">{appu === null ? "—" : formatPreciseCurrency(appu)}</strong><RealizedAppu metric={app.overviewCohorts?.available ? app.overviewCohorts.total.realizedAppu : undefined} />{" "}
          APPU
        </p>
      </div>
    </Link>
  );
}

async function WebsiteDetail({
  period,
  site,
}: {
  period: Period;
  site: WebsiteSite;
}) {
  const analyticsPromise = getWebsiteAnalytics(site, period);
  const experimentAnalyticsPromise = period === "month"
    ? analyticsPromise
    : getWebsiteAnalytics(site, "month");
  const [analyticsResult, experimentAnalyticsResult] = await Promise.allSettled([
    analyticsPromise,
    experimentAnalyticsPromise,
  ]);
  if (analyticsResult.status === "rejected") throw analyticsResult.reason;
  const analytics = analyticsResult.value;
  const experimentAnalytics = experimentAnalyticsResult.status === "fulfilled"
    ? experimentAnalyticsResult.value
    : analytics;
  const domain = site === "appsprint"
    ? "appsprint.app"
    : site === "postback"
      ? "postback.sh"
      : site === "grewit"
        ? "grewit.app"
        : "community";
  const daily = analytics?.daily.filter((row) => row.surface === "aso") ?? [];
  const visitors = analytics?.totals.asoVisits ?? 0;
  const revenueCents = daily.reduce((sum, row) => sum + row.revenue, 0) * 100;

  return (
    <div className="space-y-10">
      <div className="space-y-5">
        <Link
          href={buildAnalyticsUrl({ period })}
          className="inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-3 text-sm font-medium text-muted-foreground shadow-none ring-0 transition-all hover:text-foreground active:translate-y-px"
        >
          <ArrowLeft className="size-4" />
          All websites
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <WebsiteFavicon domain={domain} size="large" />
            <h1 className="min-w-0 text-lg font-normal text-muted-foreground sm:text-xl">
              <strong className="font-semibold text-foreground">{domain}</strong> got{" "}
              <strong className="font-semibold text-foreground">{formatNumber(visitors)} visitors</strong>{" "}
              and{" "}
              <strong className="font-semibold text-foreground">{formatRevenue(revenueCents)} revenue</strong>{" "}
              {PERIOD_SUMMARY_LABELS[period]}.
            </h1>
          </div>
          <AnalyticsPeriodSelect period={period} site={site} />
        </div>
      </div>
      {analytics ? (
        <AppSprintFunnelPanel
          analytics={analytics}
          experimentAnalytics={experimentAnalytics ?? analytics}
          showHeroExperiment={false}
          showPricingExperiment={site === "community"}
          showTrialExperiment={site === "postback"}
          showOnboardingExperiment={site === "postback"}
          showCtaExperiment={site === "appsprint"}
        />
      ) : (
        <div className={`px-6 py-16 text-center ${DASHBOARD_SURFACE_CLASS}`}>
          <p className="font-medium">{domain} analytics could not be loaded.</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Check the analytics endpoint and shared-secret configuration.
          </p>
        </div>
      )}
    </div>
  );
}

function getWebsiteAnalytics(site: WebsiteSite, period: Period) {
  return site === "appsprint"
    ? getAppSprintFunnelAnalytics(period)
    : site === "postback"
      ? getPostbackFunnelAnalytics(period)
      : site === "grewit"
        ? getGrewItFunnelAnalytics(period)
        : getCommunityFunnelAnalytics(period);
}

function AppSprintOperations() {
  return (
    <main className="min-h-screen px-4 py-6 text-foreground sm:px-8 sm:py-8">
      <div className="mx-auto w-full min-w-0 max-w-6xl">
        <div className="mb-8 flex items-center justify-between gap-3">
          <Link
            href="/analytics"
            className="inline-flex h-7 items-center gap-1 rounded-full bg-card/10 px-2.5 text-xs font-medium text-foreground/70 transition-colors hover:bg-card/15 hover:text-foreground"
          >
            <ArrowLeft className="size-3" />
            Analytics
          </Link>
          <LicensesModal />
        </div>

        <h1 className="mb-8 text-2xl font-bold tracking-tight">AppSprint ASO operations</h1>

        <h2 className="mb-4 text-lg font-bold">Live proxy health</h2>
        <div className="mb-10"><ProxyHealthPanel /></div>

        <h2 className="mb-4 text-lg font-bold">Proxy analytics</h2>
        <div className="mb-10"><ProxyAnalyticsPanel /></div>

        <h2 className="mb-4 text-lg font-bold">License usage</h2>
        <div className="mb-10"><LicenseUsagePanel /></div>

        <h2 className="mb-4 text-lg font-bold">Trial abuse</h2>
        <div className="mb-10"><TrialAbusePanel /></div>

        <h2 className="mb-4 text-lg font-bold">Feedback</h2>
        <div className="mb-10"><FeedbackPanel /></div>
      </div>
    </main>
  );
}

function buildAnalyticsUrl({
  period,
  site,
  app,
}: {
  period: Period;
  site?: WebsiteSite;
  app?: AnalyticsAppId;
}) {
  const params = new URLSearchParams();
  if (period !== "week") params.set("period", period);
  if (site) params.set("site", site);
  if (app) params.set("app", app);
  const query = params.toString();
  return `/analytics${query ? `?${query}` : ""}`;
}

function AllAppsLink({ period }: { period: Period }) {
  return (
    <Link
      href={buildAnalyticsUrl({ period })}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-card px-3 text-sm font-medium text-muted-foreground shadow-none ring-0 transition-all hover:text-foreground active:translate-y-px"
    >
      <ArrowLeft className="size-4" />
      All apps
    </Link>
  );
}

async function SousouDetail({ period }: { period: Period }) {
  const report = await getSousouAnalytics(period);
  const refreshedAt = report.snapshotUpdatedAt ? new Date(report.snapshotUpdatedAt) : null;
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <AllAppsLink period={period} />
        {refreshedAt ? <time dateTime={refreshedAt.toISOString()} className="ml-auto text-right text-xs text-muted-foreground">
          Last refreshed {APP_REFRESH_FORMATTER.format(refreshedAt)}
        </time> : null}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <SousouIcon size={40} />
          <h1 className="text-xl font-semibold">{SOUSOU_ANALYTICS_APP.name}</h1>
        </div>
        <AnalyticsPeriodSelect period={period} app="sousou" />
      </div>
      <SousouAnalyticsPanel report={report} windowLabel={APP_PERIOD_LABELS[period]} />
    </div>
  );
}

function VersyBothAnalytics({ period }: { period: Period }) {
  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <AllAppsLink period={period} />
        <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 ${DASHBOARD_SURFACE_CLASS}`}>
          <h1 className="text-lg font-semibold sm:text-xl">Versy</h1>
          <AnalyticsPeriodSelect period={period} app="versy" platform="both" />
        </div>
      </div>
      {(["ios", "android"] as const).map((platform) => (
        <Suspense key={platform} fallback={<AnalyticsDetailSkeleton period={period} app="versy" platform={platform} showPlatformLabel />}>
          <AppDetail period={period} appId="versy" platform={platform} showPlatformLabel />
        </Suspense>
      ))}
    </div>
  );
}

async function AppDetail({
  period,
  appId,
  platform,
  showPlatformLabel = false,
}: {
  period: Period;
  appId: AppId;
  platform: VersyAnalyticsPlatform;
  showPlatformLabel?: boolean;
}) {
  const platformLabel = VERSY_ANALYTICS_PLATFORM_LABELS[platform];
  const metaRoas = appId === "versy" && (!showPlatformLabel || platform === "ios") ? getVersyMetaRoas() : undefined;
  let app: MobileAppAnalytics | null = null;
  let countryBreakdown: Promise<CountryBreakdownData> | undefined;
  const iosJourneyRuns = appId === "versy" && platform === "ios" ? getVersyIOSJourneyRuns() : null;
  try {
    // Compact comparison tables do not need the detailed experiment reports.
    const current = getMobileAppById(period, appId, { sessions: false, includeReports: false, platform });
    const monthly = period === "month" ? current : getMobileAppById("month", appId, { sessions: false, includeReports: false, platform });
    // Stream the lower-page comparison independently; its monthly loader can be cold
    // even when the selected period is already saved and ready to display.
    countryBreakdown = monthly.then((report) => ({ countries: report.dataCountries ?? [],
      available: Boolean(report.cohortDataAvailable), windowLabel: "Last 30 days" }),
    () => ({ countries: [], available: false, windowLabel: "Last 30 days" }));
    app = await current;
  } catch (error) {
    const log = process.env.NODE_ENV === "development" ? console.warn : console.error;
    log("tap_and_swipe.mobile_app_detail_failed", {
      appId,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  if (!app) {
    return (
      <div className="space-y-5">
        {showPlatformLabel ? <h2 className="text-lg font-semibold">{platformLabel}</h2> : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AllAppsLink period={period} />
            <AnalyticsPeriodSelect period={period} app={appId} platform={platform} />
          </div>
        )}
        <p className="text-lg text-muted-foreground">App analytics could not be loaded.</p>
      </div>
    );
  }

  const runs = await iosJourneyRuns;
  const userJourney = app.userJourney && runs ? {
    ...app.userJourney,
    variants: app.userJourney.variants.map((variant) => ({ ...variant, run: runs[variant.key] })),
  } : app.userJourney;
  const windowLabel = APP_PERIOD_LABELS[period];
  const refreshedAt = app.snapshotUpdatedAt ? new Date(app.snapshotUpdatedAt) : null;
  const refreshTime = refreshedAt && Number.isFinite(refreshedAt.getTime()) ? (
    <time dateTime={refreshedAt.toISOString()} className="ml-auto text-right text-xs tabular-nums text-muted-foreground">
      Last refreshed {APP_REFRESH_FORMATTER.format(refreshedAt)}
    </time>
  ) : null;
  const dailyConversions = new Map<string, { installs: number; conversions: number }>();
  for (const point of app.trend) {
    const day = appDayKey(point.bucket);
    const totals = dailyConversions.get(day) ?? { installs: 0, conversions: 0 };
    totals.installs += point.downloads;
    totals.conversions += app.id === "glow" ? point.trials : point.paid;
    dailyConversions.set(day, totals);
  }
  const trend = app.trend.map((point) => ({
    date: point.bucket.toISOString(),
    visits: point.downloads,
    revenue: point.revenue,
    trialStarts: point.trials,
    rate: app.cohortDataAvailable && point.downloads > 0
      ? (app.id === "glow" ? point.trials : point.paid) / point.downloads
      : undefined,
    averageRate: app.cohortDataAvailable ? dailyRate(dailyConversions.get(appDayKey(point.bucket))) : undefined,
  }));

  return (
    <div className="w-full min-w-0 space-y-10">
      {!showPlatformLabel || refreshTime ? (
        <div className="flex w-full min-w-0 items-center gap-3">
          {showPlatformLabel ? null : <AllAppsLink period={period} />}
          {refreshTime}
        </div>
      ) : null}

      <AppOverviewPanel
        releaseExperiments={appId === "versy" && platform === "ios" ? (
          <>
            <VersyProductPanel key={period} period={period} />
            <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading Versy release experiments…</p>}>
              <VersyReleaseExperiments />
            </Suspense>
            <Suspense fallback={<p role="status" className="text-sm text-muted-foreground">Loading widget guide experiment…</p>}>
              <VersyWidgetGuideExperiment />
            </Suspense>
            <VersyExperimentHistory />
          </>
        ) : null}
        headerStart={<div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={app.iconUrl}
              alt=""
              width={40}
              height={40}
              className="size-10 shrink-0 rounded-[10px]"
            />
            {showPlatformLabel ? (
              <h2 className="min-w-0 text-lg font-semibold sm:text-xl">{platformLabel}</h2>
            ) : (
              <h1 className="min-w-0 text-lg font-semibold sm:text-xl">{app.name}</h1>
            )}
          </div>}
        headerEnd={showPlatformLabel ? undefined : <AnalyticsPeriodSelect period={period} app={app.id} platform={platform} />}
        appId={app.id}
        platform={platform}
        installs={app.downloads}
        windowLabel={windowLabel}
        trend={trend}
        overviewCohorts={app.overviewCohorts}
        markets={app.markets}
        countries={app.countries}
        dataCountries={app.dataCountries}
        cohortDataAvailable={app.cohortDataAvailable}
        plans={app.plans}
        retention={app.retention}
        trialCancelTiming={app.trialCancelTiming}
        userJourney={userJourney}
        paywallCohortComparisons={app.paywallCohortComparisons}
        journalPractice={app.journalPractice}
        yearlyPriceComparison={app.yearlyPriceComparison}
        versyPaywallComparison={app.versyPaywallComparison}
        paywallFlowComparison={app.paywallFlowComparison}
        countryComparisons={app.countryComparisons}
        appleAdsKeywords={app.appleAdsKeywords}
        countryBreakdownPromise={countryBreakdown}
        metaRoasPromise={metaRoas}
      />
    </div>
  );
}

async function VersyWidgetGuideExperiment() {
  return <VersyWidgetGuideExperimentCard report={await getVersyWidgetGuideReport()} />;
}

async function VersyReleaseExperiments() {
  return <VersyReleaseExperimentsPanel report={await getVersyReleaseReport()} />;
}

function VersyExperimentHistory() {
  const { releaseExperiments, widgetGuideExperiment } = versyExperimentHistory;
  const capturedAt = new Date(releaseExperiments.asOf);
  const label = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris",
  }).format(capturedAt);
  return <details className="min-w-0 rounded-[28px] bg-card p-4">
    <summary className="cursor-pointer text-sm font-medium">
      Results before the Superwall update · <time dateTime={capturedAt.toISOString()}>{label} Paris</time>
    </summary>
    <div className="mt-4 min-w-0 space-y-4">
      <VersyReleaseExperimentsPanel report={releaseExperiments} archived />
      <VersyWidgetGuideExperimentCard report={widgetGuideExperiment} archived />
    </div>
  </details>;
}

function formatNumber(value: number | bigint) {
  return Number(value).toLocaleString("en-US");
}

function appDayKey(date: Date) {
  const parts = Object.fromEntries(APP_DAY_FORMATTER.formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function dailyRate(totals: { installs: number; conversions: number } | undefined) {
  return totals && totals.installs > 0 ? totals.conversions / totals.installs : undefined;
}



function formatRevenue(cents: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

function formatPreciseCurrency(value: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}
