import { activitySeries, monday, type Interval } from "../product-pulse";
import { parisDate } from "./activity";
import { conversion, estimatedInstalls, type Platform, type Result } from "./impact";
import { trialTarget, type Reel } from "./model";
import type { Benchmarks } from "./proceeds";

// Apply market-specific D8 proceeds to the same positive, unrounded lift
// used for conversion. Never substitute another platform for a missing one.
export function reelValue(
  estimate: { ios: number; android: number } | undefined,
  country: string | undefined,
  platform: Platform,
  benchmarks?: Benchmarks,
): { appu?: number; proceeds?: number } {
  if (!estimate || !country) return {};
  const installs = estimatedInstalls(estimate.ios, estimate.android, platform);
  if (!installs) return { proceeds: 0 };
  let proceeds = 0;
  for (const os of ["ios", "android"] as const) {
    if (platform !== "All platforms" && platform.toLowerCase() !== os) continue;
    if (estimate[os] <= 0) continue;
    const row = benchmarks?.rows.find((b) => b.country === country && b.platform === os);
    if (!row || row.missingMoney || row.installs <= 0) return {};
    proceeds += estimate[os] * (row.net / row.installs);
  }
  return { appu: proceeds / installs, proceeds };
}

function summarize(posts: Reel[], scores: ReadonlyMap<string, Result>, platform: Platform) {
  let views = 0,
    hits = 0,
    ios = 0,
    android = 0,
    matched = 0,
    eligible = 0;
  for (const post of posts) {
    views += post.views!;
    if (post.views! >= trialTarget) hits++;
    const score = scores.get(post.id);
    const estimate = conversion(score);
    if (!score || !estimate) continue;
    ios += estimate.ios;
    android += estimate.android;
    matched += score.views;
    eligible++;
  }
  // Sum signed lift by platform before applying the zero floor. Weight conversion
  // by matched views, never by lifetime counters or the number of Reels.
  const downloads = estimatedInstalls(ios, android, platform);
  return {
    eligible,
    matched,
    ios,
    android,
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
  platform: Platform = "All platforms",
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
  const series = [...buckets].map(([date, posts]) => ({
    date,
    values: summarize(posts, scores, platform).values,
  }));
  const { values, eligible, matched } = summarize(measured, scores, platform);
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

export const ctaLabels = {
  lock_screen: "Lock-screen verse",
  explain: "Explain button",
  other: "Other CTA",
  none: "No CTA",
};
export const styleLabels = {
  classic: "Classic",
  finn: "Finn 2.5D",
  courtyard: "Painted courtyard",
  pier: "Moonlit pier",
  fox_3d: "3D fox",
  other: "Other style",
};

export function creativeLabels(r: Reel) {
  return {
    cta: r.cta ? ctaLabels[r.cta] : "Unclassified CTA",
    style: r.videoStyle ? styleLabels[r.videoStyle] : "Unclassified style",
  };
}

// The date and language selection determines the cohorts. Reuse the scores
// calculated across the whole market so a filter never reallocates an open.
export function breakdown(
  rows: Reel[],
  scores: ReadonlyMap<string, Result>,
  combined: boolean,
  platform: Platform = "All platforms",
  benchmarks?: Benchmarks,
) {
  const markets = new Map<string, Reel[]>();
  for (const r of rows) {
    if (!r.published) continue;
    const market = r.country || "Unknown market";
    if (!markets.has(market)) markets.set(market, []);
    markets.get(market)!.push(r);
  }
  return [...markets]
    .sort(([a], [b]) => a.localeCompare(b))
    .flatMap(([market, posts]) => {
      function section(title: string, label: (r: Reel) => string, defaults: string[] = []) {
        const byLabel = new Map<string, Reel[]>(defaults.map((name) => [name, []]));
        for (const r of posts) {
          const name = label(r);
          if (!byLabel.has(name)) byLabel.set(name, []);
          byLabel.get(name)!.push(r);
        }
        const groups = [...byLabel]
          .map(([name, group]) => {
            const { eligible, matched, values, ios, android } = summarize(
              group.filter((r) => r.views !== undefined),
              scores,
              platform,
            );
            const value = reelValue(matched ? { ios, android } : undefined, market, platform, benchmarks);
            return {
              name,
              total: group.length,
              eligible,
              matched,
              downloads: values[1],
              rate: values[2],
              ...value,
            };
          })
          .sort(
            (a, b) =>
              (b.rate ?? -1) - (a.rate ?? -1) || b.matched - a.matched || a.name.localeCompare(b.name),
          );
        return { title, market, groups };
      }
      return combined
        ? [section("Video style × CTA", (r) => creativeLabels(r).style + " · " + creativeLabels(r).cta)]
        : [
            section("CTA", (r) => creativeLabels(r).cta, [ctaLabels.lock_screen, ctaLabels.explain]),
            section("Video style", (r) => creativeLabels(r).style),
          ];
    });
}
