import { DashboardCard } from "./DashboardCard";
import { JourneyVersionComparison } from "./UserJourneyFunnel";
import { experimentCohortLabel } from "@/lib/app-experiment-cohort";
import { VERSY_PRICE_TEST_START_ISO, VERSY_RECOVERY_PRICES, VERSY_RETIRED_4999_YEARLY_PRICE, type VersyYearlyPriceComparison } from "@/lib/versy-yearly-price-cohorts";
import type { VersyAnalyticsPlatform } from "@/lib/versy-analytics-platform";
import { AppuReadinessIndicator } from "./AppuReadinessIndicator";
import type { PaywallCohortComparison } from "@/lib/glow-paywall-cohort-comparisons";

const priceTestStartLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  timeZone: "UTC", hourCycle: "h23",
}).format(new Date(VERSY_PRICE_TEST_START_ISO));
const retiredIosYearlyPrices = [VERSY_RETIRED_4999_YEARLY_PRICE.key];

function PriceTestCard({ title, allocation, report, runSource, cohortLabel, recovery = false, historicalRows, comparisonExcludedRows }: {
  title: string; allocation?: string; report: PaywallCohortComparison | undefined; cohortLabel: string | null;
  runSource?: PaywallCohortComparison;
  recovery?: boolean; historicalRows?: readonly string[];
  comparisonExcludedRows?: readonly string[];
}) {
  return <DashboardCard id={recovery ? "versy-recovery-price" : undefined} title={title} contentClassName="pt-0"
    titleAccessory={report && report.status !== "unavailable"
      ? <AppuReadinessIndicator cohorts={report.rows.filter(({ version }) => !comparisonExcludedRows?.includes(version))} /> : null}
    action={allocation && <span className="text-xs text-muted-foreground"
      title={recovery ? "Recovery purchases have no trial. These cohorts include all assigned users; paid conversion, APPU and refunds include subsequent purchases from any offer, including the main offer." : undefined}>
      {allocation}{recovery ? " · no trial · all offers" : ""} · {cohortLabel}
      <time className="ml-2 whitespace-nowrap" dateTime={VERSY_PRICE_TEST_START_ISO}
        title="Only users installed and assigned on or after this cutoff enter these price cohorts.">
        Since {priceTestStartLabel} UTC
      </time></span>}>
    {!report || report.status === "unavailable"
      ? <p role="status" className="py-2 text-sm text-muted-foreground">Price reporting is unavailable. Refresh to retry.</p>
      : <>
        {report.warnings.map((warning) => <p key={warning} role="status" className="pb-2 text-xs text-muted-foreground">{warning}</p>)}
        <JourneyVersionComparison cohorts={report.rows} rowLabels={report.labels} rowHeading="Price"
          historicalRows={historicalRows} comparisonExcludedRows={comparisonExcludedRows} runRows={runSource?.rows}
          allUsersOnly showAppuComparison showArpuGraph showDay8 showInstallPaid showRefundRate showTrialConversions={!recovery} showRunDuration />
      </>}
  </DashboardCard>;
}

export default function VersyYearlyPriceTable({ report, runSource, cohortLabel = experimentCohortLabel("versy"), platform = "ios" }: {
  report: VersyYearlyPriceComparison | null; runSource?: VersyYearlyPriceComparison | null; cohortLabel?: string | null; platform?: VersyAnalyticsPlatform;
}) {
  return <>
    <PriceTestCard title="Yearly prices · A/B test"
      allocation={platform === "ios" ? "50/50 for new assignments · hatched price is retired" : "Equal thirds"}
      historicalRows={platform === "ios" ? retiredIosYearlyPrices : undefined}
      comparisonExcludedRows={platform === "ios" ? retiredIosYearlyPrices : undefined}
      report={report?.current} runSource={runSource?.current} cohortLabel={cohortLabel} />
    <PriceTestCard title="Recovery prices · A/B test"
      allocation={platform === "android" ? "50/50 · independent" : undefined}
      recovery historicalRows={platform === "ios" ? [VERSY_RECOVERY_PRICES[0].key] : undefined}
      report={report?.recovery} runSource={runSource?.recovery} cohortLabel={cohortLabel} />
  </>;
}
