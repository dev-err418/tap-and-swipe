import type { ExperimentRun } from "@/lib/experiment-run";

const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Paris" });

export function ExperimentRunBadge({ run }: { run?: ExperimentRun }) {
  const days = run ? Math.floor((run.asOf - run.firstAt) / 86_400_000) : null;
  const dates = run
    ? `First recorded production entry ${date.format(run.firstAt)}. Report through ${date.format(run.asOf)}.`
    : "No recorded start date in this report.";
  return <span className="ml-1.5 inline-flex rounded-md bg-foreground/[0.065] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-muted-foreground"
    title={dates}>
    <span aria-hidden="true">{days == null ? "—" : `${days}d`}</span>
    <span className="sr-only">{days == null ? "Run duration unavailable" : `${days} ${days === 1 ? "day" : "days"} since first recorded production entry`}</span>
  </span>;
}
