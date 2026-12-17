import type { Installs } from "./impact";
import { hour } from "./model";

// Retain complete ranges, including minutes with zero events. Never infer zeros
// across an outage longer than the raw event window.
export function mergeMinutes(previous: Installs | undefined, fresh: Omit<Installs, "coverage">): Installs {
  if (previous && previous.end > fresh.end) return previous;
  const cut = Math.floor(fresh.end / hour) * hour - 38 * 24 * hour;
  function ranges(prior: Installs["coverage"], include: boolean) {
    const coverage: Installs["coverage"] = [];
    const windows = [...prior];
    if (include) windows.push([fresh.start, fresh.end]);
    // A catch-up report may also extend coverage backwards.
    windows.sort((a, b) => a[0] - b[0]);
    for (const [a, b] of windows) {
      if (b <= cut) continue;
      const tail = coverage.at(-1);
      if (tail && tail[1] >= a) tail[1] = Math.max(tail[1], b);
      else coverage.push([Math.max(a, cut), b]);
    }
    return coverage;
  }
  const coverage = ranges(previous?.coverage ?? [], true);
  const oldMarkets = new Set(previous?.counts.map((c) => c.country));
  const newMarkets = new Set(fresh.counts.map((c) => c.country));
  // Older reports without country-specific coverage were collected only for France.
  const countryCoverage: NonNullable<Installs["countryCoverage"]> = {};
  for (const country of new Set([...oldMarkets, ...newMarkets])) {
    const prior =
      previous?.countryCoverage?.[country] ??
      (country === "FR" && oldMarkets.has("FR") ? previous?.coverage : undefined) ??
      [];
    countryCoverage[country] = ranges(prior, newMarkets.has(country));
  }
  const old =
    previous?.counts.filter(
      (c) => c.stamp * 1000 >= cut && (c.stamp * 1000 < fresh.start || !newMarkets.has(c.country)),
    ) ?? [];
  return {
    start: coverage[0][0],
    end: fresh.end,
    coverage,
    countryCoverage,
    counts: [...old, ...fresh.counts],
  };
}
