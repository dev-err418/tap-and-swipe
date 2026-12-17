import type { Installs } from "./impact";
import { hour } from "./model";

// Retain complete ranges, including minutes with zero events. Never infer zeros
// across an outage longer than the raw event window.
export function mergeMinutes(previous: Installs | undefined, fresh: Omit<Installs, "coverage">): Installs {
  if (previous && previous.end > fresh.end) return previous;
  const cut = Math.floor(fresh.end / hour) * hour - 38 * 24 * hour;
  const coverage: Array<[number, number]> = [];
  for (const [a, b] of [...(previous?.coverage ?? []), [fresh.start, fresh.end]]) {
    if (b <= cut) continue;
    const tail = coverage.at(-1);
    if (tail && tail[1] >= a) tail[1] = Math.max(tail[1], b);
    else coverage.push([Math.max(a, cut), b]);
  }
  const old = previous?.counts.filter((c) => c.stamp * 1000 >= cut && c.stamp * 1000 < fresh.start) ?? [];
  return { start: coverage[0][0], end: fresh.end, coverage, counts: [...old, ...fresh.counts] };
}
