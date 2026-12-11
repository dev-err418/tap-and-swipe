import { getVersyAnalyticsChecks } from "@/lib/versy-analytics-checks";
import { DashboardCard } from "./DashboardCard";

const checkDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

export function VersyAnalyticsChecks({ asOf }: { asOf: number }) {
  const plan = getVersyAnalyticsChecks(asOf);
  return (
    <div className="mb-6">
      <DashboardCard title="Upcoming checks" id="versy-upcoming-checks">
        <p className="text-sm text-muted-foreground">{plan.currentDecision}</p>
        <ul className="mt-4 divide-y divide-border">
          {plan.checks.map(check => (
            <li key={check.id} className="grid gap-1 py-3 last:pb-0 sm:grid-cols-[10rem_1fr] sm:gap-4">
              <p className="text-xs tabular-nums text-muted-foreground">
                <time dateTime={check.checkAt}>{check.repeat ?? checkDate.format(new Date(check.checkAt)) + " Lisbon"}</time>
                {Date.parse(check.checkAt) <= asOf && <span className="ml-2 font-semibold text-foreground">Due</span>}
              </p>
              <div>
                <h3 className="text-sm font-medium">{check.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{check.action}</p>
              </div>
            </li>
          ))}
        </ul>
      </DashboardCard>
    </div>
  );
}
