"use client";

import { useMemo, type ReactNode } from "react";
import { Tooltip } from "radix-ui";
import { APPU_CONFIDENCE_LEVEL, APPU_CONFIDENCE_Z, appuComparisonReadiness, compareArpu } from "@/lib/arpu-comparison";
import type { SoftPaywallUpgrades, VersyReleaseReport } from "@/lib/versy-release-experiments";
import { ArpuComparisonCells } from "./ArpuComparisonCells";
import { DashboardCard } from "./DashboardCard";
import { ExperimentRunBadge } from "./ExperimentRunBadge";
import { ReadinessIndicator } from "./ExperimentStats";

const integer = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const experiments = {
  versy_bottom_tabs_v1: "control",
  versy_paywall_access_140_v1: "hard",
  versy_paywall_weekly_monthly_v1: "weekly",
  versy_paywall_presentation_v1: "timeline",
  versy_paywall_reminder_v1: "fixed_timing",
};

type Experiment = VersyReleaseReport["experiments"][number];

function format(value: number | null, formatter = integer) {
  return value == null ? "—" : formatter.format(value);
}

export default function VersyReleaseExperimentsPanel({ report, archived = false }: { report: VersyReleaseReport; archived?: boolean }) {
  return <section id={archived ? undefined : "versy-release-experiments"}
    aria-label={archived ? "Archived Versy release A/B tests" : "Versy release A/B tests"} className="min-w-0 scroll-mt-24 space-y-4">
    <Tooltip.Provider delayDuration={150}>
      {report.experiments.map((experiment) => <div key={experiment.id} id={archived ? undefined : experiment.id} className="scroll-mt-24 space-y-4">
        <ReleaseExperimentCard experiment={experiment} status={report.status} />
        {experiment.id === "versy_paywall_access_140_v1" && <SoftPaywallPlacements upgrades={report.softPaywallUpgrades} />}
      </div>)}
    </Tooltip.Provider>
  </section>;
}

function ReleaseExperimentCard({ experiment, status }: { experiment: Experiment; status: VersyReleaseReport["status"] }) {
  const baselineId = experiments[experiment.id];
  const { rows } = experiment;
  const { metrics, comparisons, readiness, extent } = useMemo(() => {
    const metrics = rows.map((row) => ({
      key: row.id,
      metric: {
        installs: row.users,
        installPaid: row.paid ?? 0,
        proceeds: row.proceeds ?? 0,
        proceedsVariance: row.proceedsVariance,
        missingProceeds: row.users > 0 && row.proceeds == null,
      },
    }));
    const baseline = metrics.find((row) => row.key === baselineId);
    const ordered = baseline ? [baseline, ...metrics.filter((row) => row !== baseline)] : metrics;
    const comparisons = compareArpu(ordered, "users");
    const extent = Math.max(0.1, ...comparisons.map((result) => result.interval && result.lift != null
      ? Math.abs(result.lift) + 3 * (result.interval[1] - result.interval[0]) / (2 * APPU_CONFIDENCE_Z) : 0));
    return { metrics, comparisons, readiness: appuComparisonReadiness(ordered, "users"), extent };
  }, [rows, baselineId]);
  const baselineLabel = rows.find((row) => row.id === comparisons[0]?.baseline)?.label ?? "baseline";
  const message = status === "setup_required" ? "Superwall read access is missing."
    : status === "unavailable" ? "Experiment data is unavailable. Try again later."
    : rows.some((row) => row.users > 0 && row.arpu == null) ? "Payment data is unavailable for some users." : null;

  return <DashboardCard title={experiment.title} contentClassName="pt-0"
    titleAccessory={status !== "unavailable" && status !== "setup_required" && <ReadinessIndicator readiness={readiness} />}>
    {message && <p role="status" className="mb-2 text-xs text-muted-foreground">{message}</p>}
    {experiment.excludedConflicts > 0 && <p role="status" className="mb-2 text-xs text-muted-foreground">
      {integer.format(experiment.excludedConflicts)} conflicting assignments excluded.
    </p>}
    <div role="region" aria-label={experiment.title} tabIndex={0}
      className="min-w-0 overflow-x-auto rounded-xl border border-foreground/[0.06] scrollbar-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
      <table className="w-full min-w-max text-left text-xs">
        <caption className="sr-only">{experiment.title}</caption>
        <thead className="bg-analytics-subtle text-muted-foreground">
          <tr>
            <th scope="col" className="sticky left-0 z-10 min-w-32 bg-analytics-subtle px-4 py-3 font-medium text-foreground">Variant</th>
            <Heading className="border-l border-foreground/[0.06]">Allocation</Heading>
            <Heading>Users</Heading>
            <Heading title={`Observed lift in booked net proceeds per exposed user with an approximate ${Math.round(APPU_CONFIDENCE_LEVEL * 100)}% interval`}>Booked APPU lift</Heading>
            <Heading title="Estimated chance of highest booked net proceeds per exposed user">Win %</Heading>
            <Heading title="Net proceeds to date per exposed user, including non-payers and refunds">Booked APPU</Heading>
            <Heading title="Net proceeds per exposed user with eight full days of follow-up">D8 APPU</Heading>
            <Heading>Trial start</Heading>
            <Heading>Paid conversion</Heading>
            <Heading title="Refunded users / paid users">Refund rate</Heading>
            <Heading>Net proceeds</Heading>
            <Heading>Sessions</Heading>
            <Heading title="Includes inactive days from each user's first session tracked in Superwall.">Sessions / user-day</Heading>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => <tr key={row.id} className="border-t border-foreground/[0.06]">
            <th scope="row" className="sticky left-0 z-10 whitespace-nowrap bg-card px-4 py-4 font-medium">
              {row.label}<ExperimentRunBadge run={row.run} />
            </th>
            <Value className="border-l border-foreground/[0.06]">{row.allocation === 100 / 3 ? "33⅓%" : `${row.allocation}%`}</Value>
            <Value>{format(row.users)}</Value>
            <ArpuComparisonCells result={comparisons.find((result) => result.key === row.id)!} metric={metrics[index].metric}
              label={row.label} baselineLabel={baselineLabel} extent={extent} population="users" showGraph />
            <Value className="font-semibold">{format(row.arpu, dollars)}</Value>
            <Value>{format(row.arpuD8, dollars)}<span className="ml-1 text-muted-foreground">({format(row.matureD8Users)})</span></Value>
            <Value><Conversion count={row.trials} total={row.users} /></Value>
            <Value><Conversion count={row.paid} total={row.users} /></Value>
            <Value><Conversion count={row.refundedUsers} total={row.paid ?? 0} /></Value>
            <Value>{format(row.proceeds, dollars)}</Value>
            <Value>{format(row.sessions)}</Value>
            <Value>{format(row.sessionsPerUserDay, decimal)}</Value>
          </tr>)}
        </tbody>
      </table>
    </div>
  </DashboardCard>;
}

function SoftPaywallPlacements({ upgrades }: { upgrades: SoftPaywallUpgrades }) {
  const title = "Soft paywall upgrades by placement";
  return <DashboardCard title={title} contentClassName="pt-0">
    {upgrades.status === "unavailable" ? <p role="status" className="text-xs text-muted-foreground">
      Purchase placement data is unavailable.
    </p> : <>
      <p className="mb-3 text-xs text-muted-foreground">
        First subscription start per soft-paywall user within 30 days of exposure. Paid users include trials that converted within that window.
      </p>
      {upgrades.status === "empty" && <p role="status" className="mb-3 text-xs text-muted-foreground">
        No subscription starts recorded for this cohort yet.
      </p>}
      <div role="region" aria-label={title} tabIndex={0}
        className="min-w-0 overflow-x-auto rounded-xl border border-foreground/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <table className="w-full min-w-max text-left text-xs">
          <caption className="sr-only">{title}</caption>
          <thead className="bg-analytics-subtle text-muted-foreground">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium text-foreground">Placement</th>
              <th scope="col" className="whitespace-nowrap px-4 py-3 font-medium">Surface</th>
              <Heading>Subscription starts</Heading>
              <Heading>Free trials</Heading>
              <Heading>Paid users</Heading>
            </tr>
          </thead>
          <tbody>
            {upgrades.rows.map((row) => <tr key={row.placement} className="border-t border-foreground/[0.06]">
              <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium">{row.label}</th>
              <td className="whitespace-nowrap px-4 py-4 text-muted-foreground">{row.surface}</td>
              <Value>{format(row.starts)}</Value>
              <Value>{format(row.trials)}</Value>
              <Value>{format(row.paid)}</Value>
            </tr>)}
          </tbody>
        </table>
      </div>
    </>}
  </DashboardCard>;
}

function Heading({ children, className = "", title }: { children: ReactNode; className?: string; title?: string }) {
  return <th scope="col" title={title} className={`whitespace-nowrap px-3 py-3 text-right font-medium ${className}`}>{children}</th>;
}

function Value({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <td className={`whitespace-nowrap px-3 py-4 text-right tabular-nums ${className}`}>{children}</td>;
}

function Conversion({ count, total }: { count: number | null; total: number }) {
  if (count == null || total === 0) return "—";
  return <><span className="font-semibold">{rate.format(count / total)}</span>
    <span className="ml-1 text-muted-foreground">({integer.format(count)} / {integer.format(total)})</span></>;
}
