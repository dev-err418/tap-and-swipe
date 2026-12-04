import { DashboardCard } from "@/components/analytics/DashboardCard";
import UserJourneyFunnel from "@/components/analytics/UserJourneyFunnel";
import { SOUSOU_ANALYTICS_APP, type SousouAnalyticsReport } from "@/lib/sousou-analytics";

const number = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const HEADERS = ["First version", "Tracked installs", "Onboarding completion", "Trial starts", "Paid conversion", "ARPU"];

export function SousouIcon({ size }: { size: 24 | 40 }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={SOUSOU_ANALYTICS_APP.iconUrl} alt="" width={size} height={size} className="shrink-0 rounded-[23%]" />
  );
}

export function sousouAnalyticsStatus(report: SousouAnalyticsReport) {
  if (report.status === "setup_required") return "Superwall analytics setup required.";
  if (report.status === "unavailable") return "Sousou analytics is temporarily unavailable.";
  if (report.status === "empty") return "No tracked installs in this period.";
  return null;
}

export function sousouCompletionRate({ started, completed }: SousouAnalyticsReport["onboarding"]) {
  return started ? percent.format(completed / started) : "—";
}

export function SousouAnalyticsPanel({ report, windowLabel }: { report: SousouAnalyticsReport; windowLabel: string }) {
  const status = sousouAnalyticsStatus(report);
  if (status) return <p className="text-sm text-muted-foreground">{status}</p>;

  return (
    <div className="space-y-4">
      <UserJourneyFunnel report={report.journey} windowLabel={windowLabel} inline={{
        summary: report.onboarding.started
          ? `${sousouCompletionRate(report.onboarding)} overall · ${number.format(report.onboarding.completed)} of ${number.format(report.onboarding.started)} finished`
          : "No onboarding starts tracked in this period.",
        audience: "onboarding starters",
      }} />

      <DashboardCard title="App versions" contentClassName="pt-0">
        <div className="overflow-x-auto rounded-xl border border-foreground/[0.06]" role="region" aria-label="Sousou app versions" tabIndex={0}>
          <table className="w-full min-w-max text-left text-xs tabular-nums">
            <thead className="bg-analytics-subtle text-muted-foreground">
              <tr>{HEADERS.map((heading, index) => (
                <th scope="col" key={heading} className={`px-4 py-3 font-medium ${index ? "text-right" : "text-foreground"}`}>{heading}</th>
              ))}</tr>
            </thead>
            <tbody>
              {report.versions.map((row) => (
                <tr key={row.version} className="border-t border-foreground/[0.06]">
                  <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium">{row.version === "unknown" ? "Unknown" : row.version}</th>
                  <td className="px-4 py-3 text-right">{number.format(row.installs)}</td>
                  <td className="px-4 py-3 text-right" title={`${number.format(row.completed)} finished / ${number.format(row.started)} started`}>{sousouCompletionRate(row)}</td>
                  <td className="px-4 py-3 text-right">{number.format(row.trials)}</td>
                  <td className="px-4 py-3 text-right" title={row.paidRate == null ? "Some payment amounts are unavailable" : `${number.format(row.paid)} paid users / ${number.format(row.installs)} installs`}>
                    {row.paidRate == null ? "—" : percent.format(row.paidRate)}
                  </td>
                  <td className="px-4 py-3 text-right" title={row.arpu == null ? "Some proceeds are unavailable" : undefined}>{row.arpu == null ? "—" : currency.format(row.arpu)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </DashboardCard>
    </div>
  );
}
