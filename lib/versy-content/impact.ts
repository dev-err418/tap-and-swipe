import { hour, type Reel } from "./model";

export type Reading = { id: string; time: number; views: number };
export type Installs = {
  start: number;
  end: number;
  counts: { platform: "ios" | "android"; stamp: number; country: string; installs: number }[];
};
type MarketHour = { total: number; deltas: Map<string, number>; incomplete: boolean };
export type Result = { hours: number; views: number; ios: number; android: number; at6?: number; at24?: number };

// A proxy for context, never user-level attribution. A market-hour goes to
// at most one Reel. Ignore resets, long gaps, partial hours and absent markets.
export function impact(reels: Reel[], history: Reading[], report?: Installs) {
  const output = new Map<string, Result>();
  const buckets = new Map<string, MarketHour>();
  const observations = new Map<string, Reading[]>();
  for (const p of history) {
    if (!observations.has(p.id)) observations.set(p.id, []);
    observations.get(p.id)!.push(p);
  }
  for (const r of reels) {
    if (!r.published || !r.country) continue;
    const points = observations.get(r.id) ?? [];
    const result: Result = { hours: 0, views: 0, ios: 0, android: 0 };
    output.set(r.id, result);
    const samples = new Map<number, number>();
    const distances = new Map<number, number>();
    for (const p of points) {
      const age = (p.time - r.published) / hour;
      if (age >= 6 && age < 7) result.at6 ??= p.views;
      if (age >= 24 && age < 25) result.at24 ??= p.views;
      const boundary = Math.round(p.time / hour) * hour;
      const distance = Math.abs(p.time - boundary);
      if (distance <= 10 * 60000 && distance < (distances.get(boundary) ?? Infinity)) {
        samples.set(boundary, p.views);
        distances.set(boundary, distance);
      }
    }
    if (!report) continue;
    for (let t = Math.max(report.start, Math.ceil(r.published / hour) * hour); t < report.end; t += hour) {
      if (t >= r.published + 30 * 24 * hour) break;
      const key = r.country + "-" + t;
      const b: MarketHour = buckets.get(key) ?? { total: 0, deltas: new Map(), incomplete: false };
      const first = samples.get(t),
        last = samples.get(t + hour);
      if (first === undefined || last === undefined || last < first) b.incomplete = true;
      else {
        b.total += last - first;
        b.deltas.set(r.id, last - first);
      }
      buckets.set(key, b);
    }
  }
  if (report)
    for (const [key, b] of buckets) {
      if (b.incomplete || b.total < 500) continue;
      const winner = [...b.deltas].find(([, delta]) => delta >= b.total * 0.6);
      if (!winner) continue;
      const rows = report.counts.filter((c) => c.country + "-" + c.stamp * 1000 === key);
      if (!rows.length) continue;
      const out = output.get(winner[0])!;
      out.hours++;
      out.views += b.total;
      for (const row of rows) out[row.platform] += row.installs;
    }
  return output;
}
