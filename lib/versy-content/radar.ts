import { activitySeries, monday, type Interval } from "../product-pulse";
import { parisDate } from "./activity";
import { conversion, type Result } from "./impact";
import { trialTarget, type Reel } from "./model";

function summarize(posts: Reel[], scores: ReadonlyMap<string, Result>) {
  let views = 0,
    hits = 0,
    net = 0,
    matched = 0,
    eligible = 0;
  for (const post of posts) {
    views += post.views!;
    if (post.views! >= trialTarget) hits++;
    const score = scores.get(post.id);
    const estimate = conversion(score);
    if (!score || !estimate) continue;
    net += estimate.net;
    matched += score.views;
    eligible++;
  }
  // Combine signed lift before applying the zero floor. Weight the conversion
  // by matched views, never by lifetime counters or the number of Reels.
  const downloads = Math.max(0, net);
  return {
    eligible,
    matched,
    values: [
      posts.length ? views : undefined,
      matched ? downloads : undefined,
      matched ? (100 * downloads) / matched : undefined,
      posts.length ? hits : undefined,
    ],
  };
}

// Group each Reel by Paris publication date. Estimates require enough matched
// observations for that Reel, independently of whether it has a view counter.
export function radar(
  reels: Reel[],
  start: string,
  end: string,
  unit: Interval,
  scope: string,
  scores: ReadonlyMap<string, Result> = new Map(),
) {
  const { bars } = activitySeries([], () => "", start, end, unit);
  const buckets = new Map(bars.map(({ date }) => [date, [] as Reel[]]));
  const rows: Reel[] = [];
  const measured: Reel[] = [];
  for (const reel of reels) {
    if (!reel.published || (scope !== "All languages" && reel.language.toUpperCase() !== scope)) continue;
    const date = parisDate(reel.published);
    if (date < start || date > end) continue;
    rows.push(reel);
    if (reel.views === undefined) continue;
    measured.push(reel);
    buckets.get(unit === "Day" ? date : monday(date))!.push(reel);
  }
  const series = [...buckets].map(([date, posts]) => ({ date, values: summarize(posts, scores).values }));
  const { values, eligible, matched } = summarize(measured, scores);
  const cards = ["Total views", "Organic downloads", "Conversion to downloads", "10k+ Reels"].map(
    (label, index) => {
      const points = series.map(({ date, values }) => ({ date, count: values[index] }));
      return {
        label,
        total: values[index],
        bars: points,
        peak: Math.max(Number.EPSILON, ...points.map((p) => p.count ?? 0)),
      };
    },
  );
  return { rows, cards, measured: measured.length, eligible, matched };
}
