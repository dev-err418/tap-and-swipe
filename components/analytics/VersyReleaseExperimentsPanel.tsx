import { AppExperimentLayout, ExperimentTable, ExperimentTh as Th, ExperimentNumberTd as NumberTd } from "./AppExperimentLayout";
import type { VersyReleaseReport } from "@/lib/versy-release-experiments";

const integer = new Intl.NumberFormat("en-US");
const decimal = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const rate = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const exposureDescriptions: Record<string, string> = {
  versy_bottom_tabs_v1: "Starts when the assigned Home layout appears.",
  versy_paywall_access_140_v1: "Starts at the first onboarding paywall. In-app upgrade sheets are dismissible in both arms.",
  versy_paywall_weekly_monthly_v1: "Starts when the assigned no-trial plan appears alongside the annual plan. Revenue includes purchases of either option.",
};

function format(value: number | null, formatter = integer) {
  return value == null ? "—" : formatter.format(value);
}

export default function VersyReleaseExperimentsPanel({ report }: { report: VersyReleaseReport }) {
  const message = report.status === "setup_required" ? "PostHog or Superwall read access is missing."
    : report.status === "unavailable" ? "Experiment data is unavailable. Try again later."
    : report.status === "empty" ? "Waiting for production users to see their assigned experience."
    : null;

  return <section aria-label="Versy 1.4.0 A/B tests" className="space-y-4">
    {report.experiments.map((experiment) => <AppExperimentLayout key={experiment.id} title={experiment.title}>
      <div className="space-y-1 px-4 pb-3 text-xs text-muted-foreground">
        <p>iOS 1.4.0 enrollment · all countries · outcomes in the first 30 days after exposure</p>
        <p>{exposureDescriptions[experiment.id]}</p>
        {message && <p role="status">{message}</p>}
        {experiment.excludedConflicts > 0 && <p role="status">{integer.format(experiment.excludedConflicts)} conflicting assignments excluded.</p>}
        {!message && experiment.rows.some((row) => row.users > 0 && row.arpu == null)
          && <p role="status">Some payment data is unavailable. Engagement is still shown.</p>}
      </div>
      <ExperimentTable caption={experiment.title} headings={<>
        <Th>Variant</Th>
        <Th right>Allocation</Th>
        <Th right>Users</Th>
        <Th right>Sessions</Th>
        <Th right>Sessions / user-day</Th>
        <Th right>Trials</Th>
        <Th right>Paid users</Th>
        <Th right>Paid rate</Th>
        <Th right>Refunded users</Th>
        <Th right>Refund rate</Th>
        <Th right>Net proceeds</Th>
        <Th right>ARPU</Th>
        <Th right>D8 ARPU</Th>
      </>}>
        {experiment.rows.map((row) => <tr key={row.id} className="border-b border-foreground/[0.07]">
          <th scope="row" className="whitespace-nowrap px-4 py-3 text-left font-medium">{row.label}</th>
          <NumberTd>{row.allocation}%</NumberTd>
          <NumberTd>{format(row.users)}</NumberTd>
          <NumberTd>{format(row.sessions)}</NumberTd>
          <NumberTd>{format(row.sessionsPerUserDay, decimal)}</NumberTd>
          <NumberTd>{format(row.trials)}</NumberTd>
          <NumberTd>{format(row.paid)}</NumberTd>
          <NumberTd>{format(row.paidRate, rate)}</NumberTd>
          <NumberTd>{format(row.refundedUsers)}</NumberTd>
          <NumberTd>{format(row.refundRate, rate)}</NumberTd>
          <NumberTd>{format(row.proceeds, dollars)}</NumberTd>
          <NumberTd>{format(row.arpu, dollars)}</NumberTd>
          <NumberTd>{format(row.arpuD8, dollars)}{row.arpuD8 != null && <span className="ml-1 text-xs text-muted-foreground">({format(row.matureD8Users)})</span>}</NumberTd>
        </tr>)}
      </ExperimentTable>
      <p className="px-4 py-3 text-xs text-muted-foreground">
        Net USD proceeds include refunds. ARPU includes non-payers. Refund rate is refunded users divided by paid users.
        Session rates include inactive days. D8 ARPU uses users with eight full days of follow-up.
      </p>
    </AppExperimentLayout>)}
  </section>;
}
