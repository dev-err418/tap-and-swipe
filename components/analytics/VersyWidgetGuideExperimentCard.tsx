import type { WidgetGuideReport } from "@/lib/versy-widget-guide-experiment";
import { DashboardCard } from "./DashboardCard";
import Day8Appu from "./Day8Appu";

const integer = new Intl.NumberFormat("en-US");
const percent = new Intl.NumberFormat("en-US", { style: "percent", maximumFractionDigits: 1 });
const numberCell = "whitespace-nowrap px-4 py-3 text-right tabular-nums";
const notices = {
  setup_required: "Superwall read access is missing.",
  unavailable: "Widget guide results are temporarily unavailable.",
  empty: "Waiting for guide views reported to Superwall.",
  ready: null,
};

export function VersyWidgetGuideExperimentCard({ report, archived = false }: { report: WidgetGuideReport; archived?: boolean }) {
  const baseline = report.rows[0]?.installRateD7;
  const challenger = report.rows[1]?.installRateD7;
  const lift = baseline != null && challenger != null ? (challenger - baseline) * 100 : null;
  const notice = notices[report.status];
  const unavailable = report.status === "setup_required" || report.status === "unavailable";
  const headings = ["Allocation", "Exposed", "Installed so far", "Add widget rate (D7)"];
  if (!archived) headings.push("D8 APPU");

  return <DashboardCard title="Add Widget guide A/B test" id={archived ? undefined : "versy-widget-guide-experiment"}>
    <p className="mb-3 text-xs text-muted-foreground">
      Counts people shown a guide with no Versy widget installed. The D7 rate uses cohorts with seven full days of follow-up and counts installations detected by iOS within that window.
    </p>
    {notice && <p role="status" className="mb-3 text-xs text-muted-foreground">{notice}</p>}
    <div role="region" aria-label="Add Widget guide results" tabIndex={0}
      className="min-w-0 overflow-x-auto rounded-xl border border-foreground/[0.06] focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-max text-left text-xs">
        <thead className="bg-analytics-subtle text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium text-foreground">Variant</th>
            {headings.map((heading) =>
              <th key={heading} scope="col" className={`${numberCell} font-medium`}>{heading}</th>)}
          </tr>
        </thead>
        <tbody>
          {report.rows.map((row) => <tr key={row.id} className="border-t border-foreground/[0.06]">
            <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium">{row.label}</th>
            <td className={numberCell}>{row.allocation}%</td>
            <td className={numberCell}>{unavailable ? "—" : integer.format(row.users)}</td>
            <td className={numberCell}>{unavailable ? "—" : integer.format(row.installed)}</td>
            <td className={numberCell}>{row.installRateD7 == null ? "—" : <>
              <span className="font-semibold">{percent.format(row.installRateD7)}</span>
              <span className="ml-1 text-muted-foreground">({integer.format(row.matureInstalled)} / {integer.format(row.matureUsers)})</span>
            </>}</td>
            {!archived && <td className={numberCell}><Day8Appu metric={row.day8} /></td>}
          </tr>)}
        </tbody>
      </table>
    </div>
    {lift != null && <p className="mt-3 text-xs text-muted-foreground">
      Observed D7 difference for the new guide {lift >= 0 ? "+" : "−"}{Math.abs(lift).toFixed(1)} percentage points.
    </p>}
  </DashboardCard>;
}
