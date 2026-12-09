"use client";

import VersyPaywallNotePanel from "./VersyPaywallNotePanel";
import { DashboardCard } from "./DashboardCard";
import { JourneyVersionComparison } from "./UserJourneyFunnel";
import { experimentCohortLabel } from "@/lib/app-experiment-cohort";
import type { VersyPaywallComparison } from "@/lib/versy-paywall-comparison";
import type { VersyAnalyticsPlatform } from "@/lib/versy-analytics-platform";

const retiredIosPaywalls = ["dismissible", "bible_scroll", "bible_scroll_animations", "bible_scroll_videos"];

export default function VersyPaywallComparisonPanel({ report, runSource, cohortLabel = experimentCohortLabel("versy"), platform = "ios", country = "all" }: {
  report: VersyPaywallComparison | null; runSource?: VersyPaywallComparison | null; cohortLabel?: string | null; platform?: VersyAnalyticsPlatform; country?: string;
}) {
  const historicalRows = platform === "ios" ? retiredIosPaywalls : undefined;
  return <>
    {report?.scrollAccess && <DashboardCard title="Historical Scroll paywall · Hard vs soft" contentClassName="pt-0">
      {report.scrollAccess.overall.status === "empty" && <p className="pb-3 text-sm text-muted-foreground">No historical Scroll paywall enrollments in this view.</p>}
      <JourneyVersionComparison cohorts={report.scrollAccess.overall.rows} rowLabels={report.scrollAccess.overall.labels} rowHeading="Paywall"
        allUsersOnly showInstallPaid showRefundRate showRunDuration runRows={runSource?.scrollAccess?.overall.rows} />
      <p className="pb-2 pt-4 text-xs font-medium">By Scroll variant</p>
      <JourneyVersionComparison cohorts={report.scrollAccess.flows.rows} rowLabels={report.scrollAccess.flows.labels} rowHeading="Paywall"
        allUsersOnly showInstallPaid showRefundRate showRunDuration runRows={runSource?.scrollAccess?.flows.rows} />
    </DashboardCard>}
    <DashboardCard id="versy-onboarding-paywalls" title="Onboarding paywalls" contentClassName="pt-0"
    action={<span className="text-xs text-muted-foreground">{historicalRows && "Hatched rows are retired · "}{cohortLabel}</span>}>
    {!report || report.status === "unavailable"
      ? <p role="status" className="py-2 text-sm text-muted-foreground">Paywall comparison is unavailable. Refresh to retry.</p>
      : <>
        {report.warnings.filter((warning) => !/^\d+ invalid original onboarding records were excluded\.$/.test(warning)).map((warning) => <p key={warning} role="status" className="pb-2 text-xs text-muted-foreground">{warning}</p>)}
        <JourneyVersionComparison cohorts={report.rows} rowLabels={report.labels} rowHeading="Paywall" historicalRows={historicalRows}
          allUsersOnly showInstallPaid showRefundRate showRunDuration runRows={runSource?.rows} />
      </>}
  </DashboardCard>
    {platform === "ios" && report?.onboardingExperiments?.map((experiment) =>
      <DashboardCard key={experiment.id} title={`Onboarding A/B test · ${experiment.title}`} contentClassName="pt-0">
        <JourneyVersionComparison cohorts={experiment.rows} rowLabels={experiment.labels} rowHeading="Assigned flow"
          allUsersOnly showDay8 showInstallPaid showRefundRate showRunDuration
          runRows={runSource?.onboardingExperiments?.find(({ id }) => id === experiment.id)?.rows} />
      </DashboardCard>)}
    {report?.noteExperiment && <VersyPaywallNotePanel report={report.noteExperiment} runSource={runSource?.noteExperiment} country={country} platform={platform} />}
  </>;
}
