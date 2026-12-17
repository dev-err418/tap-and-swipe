import type { LabRun } from "./versy-lab";

export const milestones = { ready: "Ready for dev", launched: "Launched", analyzed: "Analyzed" };
export type Milestone = keyof typeof milestones;
export const phases = ["In design", "Ready for dev", "In development", "Shipped, gathering data", "To analyze"] as const;
export type Interval = "Day" | "Week";
export const labMaxAge = 300_000;
export const day = 86400000;
export const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const shortDate = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" });
export const short = (date: string) => shortDate.format(Date.parse(date));
export function monday(date: string) {
  return iso(Date.parse(date) - ((new Date(date).getUTCDay() + 6) % 7) * day);
}

export function phase(run: LabRun, today: string) {
  if (run.analyzed && run.analyzed <= today) return "Analyzed";
  if (run.review && run.review <= today) return "To analyze";
  if (run.launched && run.launched <= today) return "Shipped, gathering data";
  if (run.developmentStarted && run.developmentStarted <= today) return "In development";
  if (run.ready && run.ready <= today) return "Ready for dev";
  return "In design";
}

const cardPhase = {
  ready: "Ready for dev",
  launched: "Shipped, gathering data",
  analyzed: "Analyzed",
} as const satisfies Record<Milestone, ReturnType<typeof phase>>;

export function series(runs: LabRun[], key: Milestone, start: string, end: string, unit: Interval) {
  const members = runs.filter(run => phase(run,end) === cardPhase[key] && !!run[key] &&
    (key === "ready" || run[key]! >= start));
  return activitySeries(members, run => run[key]!, start, end, unit);
}

// Members can include a waiting queue older than the chart.
export function activitySeries<T>(members:T[], dateFor:(item:T)=>string, start:string, end:string, unit:Interval) {
  const buckets = new Map<string, number>();
  const bucket = unit === "Day" ? (d: string) => d : monday;
  for (let t = Date.parse(bucket(start)); t <= Date.parse(end); t += (unit === "Day" ? 1 : 7) * day) buckets.set(iso(t), 0);
  for (const item of members) {
    const date = dateFor(item);
    if(date < start || date > end) continue;
    const label = bucket(date);
    buckets.set(label, (buckets.get(label) ?? 0) + 1);
  }
  const bars = [...buckets].map(([date, count]) => ({date, count}));
  const peak = bars.reduce((best, bar) => bar.count > best.count ? bar : best, {date: "", count: 0});
  return { total: members.length, members, bars, peak };
}

export function compareRuns(a: LabRun, b: LabRun) {
  if (a.platform !== b.platform) return a.platform === "ios" ? -1 : 1;
  const latest = (r: LabRun) => r.analyzed ?? r.launched ?? r.developmentStarted ?? r.ready ?? r.designed ?? "";
  return latest(b).localeCompare(latest(a));
}

export function launchAge(launched: string | undefined, today: string) {
  if (!launched || launched > today) return "—";
  return `${(Date.parse(today) - Date.parse(launched)) / day}d ago`;
}
