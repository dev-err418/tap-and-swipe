import { activeABTestCount } from "@/lib/app-experiment-map";
import { DASHBOARD_SURFACE_CLASS } from "@/components/analytics/dashboard-surface";
import type { AnalyticsAccess, AnalyticsAppId } from "@/lib/analytics-access";
import { SOUSOU_ANALYTICS_APP } from "@/lib/sousou-analytics";

type Period = "day" | "yesterday" | "3days" | "week" | "month" | "all";

const PERIOD_SUMMARY: Record<Period, string> = {
  day: "today",
  yesterday: "yesterday",
  "3days": "in the last 3 days",
  week: "last week",
  month: "last month",
  all: "across all time",
};

const APPS = [
  {
    id: "poky",
    name: "Poky",
    iconUrl: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/5e/46/3f/5e463fde-45e6-7fdc-ce5a-bb5b73af405d/AppIcon-0-0-1x_U007ephone-0-1-sRGB-85-220.png/512x512bb.jpg",
  },
  {
    id: "glow",
    name: "Glow",
    iconUrl: "/community-icons/glow-wordmark.png",
  },
  {
    id: "versy",
    name: "Versy",
    iconUrl: "/community-icons/versy.png",
  },
  SOUSOU_ANALYTICS_APP,
] as const;

const WEBSITES = [
  { domain: "appsprint.app", iconUrl: "https://appsprint.app/app-icon.png", invert: false },
  { domain: "community", iconUrl: "/icon.png", invert: true },
] as const;

export function analyticsPeriodSummary(period: string) {
  return period in PERIOD_SUMMARY ? PERIOD_SUMMARY[period as Period] : PERIOD_SUMMARY.week;
}

export function AnalyticsDirectorySkeleton({ periodLabel, access }: { periodLabel: string; access: AnalyticsAccess }) {
  return (
    <div className="space-y-12">
      <AppDirectorySkeleton periodLabel={periodLabel} name={access.name} appIds={access.appIds} />
      {access.canManage ? <WebsiteDirectorySkeleton periodLabel={periodLabel} /> : null}
    </div>
  );
}

export function AppTotalsSkeleton({ periodLabel, name = "Arthur" }: { periodLabel: string; name?: string }) {
  return (
    <p className="min-w-0 text-lg text-muted-foreground sm:text-xl">
      Hey {name}, you got <MetricBone /> downloads and <MetricBone /> proceeds {periodLabel}.
    </p>
  );
}

export function WebsiteTotalsSkeleton({ periodLabel }: { periodLabel: string }) {
  return (
    <p className="min-w-0 text-lg text-muted-foreground sm:text-xl">
      Hey Arthur, you got <MetricBone /> visitors and made <MetricBone /> {periodLabel}.
    </p>
  );
}

export function AppCardSkeleton({ id }: { id: AnalyticsAppId }) {
  const app = APPS.find((item) => item.id === id)!;
  return (
    <DirectoryCardSkeleton
      title={app.name}
      iconUrl={app.iconUrl}
      tests={activeABTestCount(app.id)}
      metric="app"
    />
  );
}

export function WebsiteCardSkeleton({ domain }: { domain: "appsprint.app" | "community" }) {
  const site = WEBSITES.find((item) => item.domain === domain)!;
  return (
    <DirectoryCardSkeleton
      title={site.domain}
      iconUrl={site.iconUrl}
      invert={site.invert}
      metric="website"
    />
  );
}

export function AppDirectorySkeleton({ periodLabel, name, appIds }: { periodLabel: string; name: string; appIds: readonly AnalyticsAppId[] }) {
  return (
    <section className="space-y-6" aria-busy="true" aria-label="Loading apps">
      <AppTotalsSkeleton periodLabel={periodLabel} name={name} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {APPS.filter((app) => appIds.includes(app.id)).map((app) => (
          <DirectoryCardSkeleton
            key={app.name}
            title={app.name}
            iconUrl={app.iconUrl}
            tests={activeABTestCount(app.id)}
            metric="app"
          />
        ))}
      </div>
    </section>
  );
}

export function WebsiteDirectorySkeleton({ periodLabel }: { periodLabel: string }) {
  return (
    <section className="space-y-6" aria-busy="true" aria-label="Loading websites">
      <WebsiteTotalsSkeleton periodLabel={periodLabel} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {WEBSITES.map((site) => (
          <DirectoryCardSkeleton
            key={site.domain}
            title={site.domain}
            iconUrl={site.iconUrl}
            invert={site.invert}
            metric="website"
          />
        ))}
      </div>
    </section>
  );
}

function DirectoryCardSkeleton({
  title,
  iconUrl,
  invert = false,
  tests = 0,
  metric,
}: {
  title: string;
  iconUrl: string;
  invert?: boolean;
  tests?: number;
  metric: "app" | "website";
}) {
  const testLabel = tests > 0 ? `${tests} A/B ${tests === 1 ? "test" : "tests"} running` : null;
  return (
    <div className={`relative overflow-hidden p-6 ${DASHBOARD_SURFACE_CLASS}`}>
      {testLabel ? (
        <span
          aria-label={testLabel}
          className="absolute top-4 right-4 inline-flex size-6 items-center justify-center rounded-full bg-destructive/100 text-xs font-bold leading-none tabular-nums text-white shadow-sm ring-2 ring-card"
        >
          {tests}
        </span>
      ) : null}
      <div className="flex items-center gap-3 pr-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={iconUrl}
          alt=""
          width={24}
          height={24}
          className={`size-6 shrink-0 rounded-md ${invert ? "invert" : ""}`}
        />
        <h2 className="truncate text-xl font-semibold tracking-tight">{title}</h2>
      </div>
      <div aria-hidden className="my-3 h-32 rounded-xl bg-foreground/[0.04] motion-safe:animate-pulse" />
      <p className="text-base text-muted-foreground">
        {metric === "app" ? (
          <>
            <MetricBone /> proceeds
            <span className="mx-2 text-muted-foreground">•</span>
            <MetricBone /> APPU
          </>
        ) : (
          <>
            <MetricBone /> visitors
            <span className="mx-2 text-muted-foreground">•</span>
            <MetricBone /> revenue
          </>
        )}
      </p>
    </div>
  );
}

function MetricBone() {
  return (
    <span
      aria-hidden
      className="inline-block h-[1.05em] w-14 translate-y-[0.12em] rounded bg-foreground/10 align-middle motion-safe:animate-pulse"
    />
  );
}
