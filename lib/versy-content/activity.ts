import { activitySeries, type Interval } from "../product-pulse";
import { localTime, type Reel, type Source, type Studio } from "./model";

export const stages = ["Sourcing", "Creation", "Iteration", "Published"] as const;
export type Stage = (typeof stages)[number];
export type Entry = { stage: Stage; date: string; source?: Source; reel?: Reel };
export const parisDate = (time: number) => localTime(time, "Europe/Paris").slice(0, 10);

export function entries(studio: Studio): Entry[] {
  const result: Entry[] = studio.sources.map((source) => ({ stage: "Sourcing", date: source.observed, source }));
  for (const reel of studio.reels) {
    const source = studio.sources.find((s) => s.id === reel.source);
    if (reel.asset)
      result.push({ stage: reel.parent ? "Iteration" : "Creation", date: parisDate(reel.created), source, reel });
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
