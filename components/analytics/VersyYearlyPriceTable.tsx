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
const recoveryPriceRows = VERSY_RECOVERY_PRICES.map(({ key }) => key);

function PriceTestCard({ id, title, allocation, report, runSource, cohortLabel, recovery = false, observational = false, historicalRows, comparisonExcludedRows }: {
  id?: string;
  title: string; allocation?: string; report: PaywallCohortComparison | undefined; cohortLabel: string | null;
  runSource?: PaywallCohortComparison;
  recovery?: boolean; observational?: boolean; historicalRows?: readonly string[];
  comparisonExcludedRows?: readonly string[];
}) {
  return <DashboardCard id={id} title={title} contentClassName="pt-0"
    titleAccessory={!observational && report && report.status !== "unavailable"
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
          allUsersOnly showAppuComparison={!observational} showArpuGraph={!observational} showDay8 showInstallPaid showRefundRate showTrialConversions={!recovery} showRunDuration />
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
    {platform === "ios" && <PriceTestCard id="versy-recovery-price" title="Recovery prices · fixed offers"
      allocation="€19.99/year on the Spanish App Store · €24.99 reference offer elsewhere"
      recovery observational comparisonExcludedRows={recoveryPriceRows}
      report={report?.recoveryRollout ?? undefined} runSource={runSource?.recoveryRollout ?? undefined} cohortLabel={cohortLabel} />}
    <PriceTestCard id={platform === "android" ? "versy-recovery-price" : undefined}
      title={platform === "android" ? "Recovery prices · A/B test" : "Recovery prices · historical A/B test"}
      allocation={platform === "android" ? "50/50 · independent" : "Historical 50/50"}
      recovery historicalRows={platform === "ios" ? recoveryPriceRows : undefined}
      report={report?.recovery} runSource={runSource?.recovery} cohortLabel={cohortLabel} />
  </>;
}
