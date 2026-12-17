import { activitySeries, monday, type Interval } from "../product-pulse";
import { parisDate } from "./activity";
import { trialTarget, type Reel } from "./model";

function summarize(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return [
    sorted.reduce((sum, n) => sum + n, 0),
    sorted.length ? median : undefined,
    sorted.at(-1),
    sorted.filter((n) => n >= trialTarget).length,
  ];
}

// Each publication contributes its latest cumulative count exactly once.
// A missing Instagram reading is different from a measured zero.
export function radar(reels: Reel[], start: string, end: string, unit: Interval, scope: string) {
  const { bars } = activitySeries([], () => "", start, end, unit);
  const buckets = new Map(bars.map(({ date }) => [date, [] as number[]]));
  const rows: Reel[] = [];
  const values: number[] = [];
  for (const reel of reels) {
    if (!reel.published || (scope !== "All languages" && reel.language.toUpperCase() !== scope)) continue;
    const date = parisDate(reel.published);
    if (date < start || date > end) continue;
    rows.push(reel);
    if (reel.views === undefined) continue;
    values.push(reel.views);
    buckets.get(unit === "Day" ? date : monday(date))!.push(reel.views);
  }
  const series = [...buckets].map(([date, counts]) => ({
    date,
    values: summarize(counts),
    missing: !counts.length,
  }));
  const totals = summarize(values);
  const cards = ["Total views", "Median views", "Top Reel", "10k+ Reels"].map((label, index) => {
    const points = series.map(({ date, values, missing }) => ({
      date,
      count: missing ? undefined : values[index],
    }));
    return {
      label,
      total: values.length ? totals[index] : undefined,
      bars: points,
      peak: Math.max(1, ...points.map((p) => p.count ?? 0)),
    };
  });
  return { rows, cards, measured: values.length };
}
