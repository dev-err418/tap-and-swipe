import { activitySeries, type Interval } from "../product-pulse";
import { scheduled } from "./schedule";
import { localTime, type Reel, type Source, type Studio } from "./model";

export const stages = ["Sourcing", "Scheduled", "Iteration", "Published"] as const;
export type Stage = (typeof stages)[number];
export type Entry = { stage: Stage | "Draft"; date: string; source?: Source; reel?: Reel };
export const parisDate = (time: number) => localTime(time, "Europe/Paris").slice(0, 10);

export function entries(studio: Studio): Entry[] {
  const result: Entry[] = studio.sources.map((source) => ({
    stage: "Sourcing",
    date: source.observed,
    source,
  }));
  for (const reel of studio.reels) {
    const source = studio.sources.find((s) => s.id === reel.source);
    if (reel.asset && reel.parent)
      result.push({ stage: "Iteration", date: parisDate(reel.created), source, reel });
    if (scheduled(reel)) {
      const zone = studio.accounts?.find((a) => a.id === reel.account)?.zone ?? "Europe/Paris";
      result.push({ stage: "Scheduled", date: localTime(reel.at, zone).slice(0, 10), source, reel });
    } else if (reel.asset && !reel.parent && !reel.published)
      result.push({ stage: "Draft", date: parisDate(reel.created), source, reel });
    if (reel.published) result.push({ stage: "Published", date: parisDate(reel.published), source, reel });
  }
  return result.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      (b.reel?.published ?? b.reel?.created ?? b.source?.views ?? 0) -
        (a.reel?.published ?? a.reel?.created ?? a.source?.views ?? 0),
  );
}
export function activity(items: Entry[], stage: Stage, start: string, end: string, unit: Interval) {
  return activitySeries(
    items.filter((e) => e.stage === stage && e.date >= start && e.date <= end),
    (e) => e.date,
    start,
    end,
    unit,
  );
}
