import { matchSpikes, considerPeak } from "./spikes";
import { androidBackground, matchesMarket } from "./markets";
import { hour, minute, trackingWindow, type Reel } from "./model";

export type Reading = { id: string; time: number; views: number; until?: number };
export type Installs = {
  start: number;
  end: number;
  coverage: [number, number][];
  countryCoverage?: Record<string, [number, number][]>;
  counts: {
    platform: "ios" | "android";
    stamp: number;
    country: string;
    installs: number;
    unknown: number;
  }[];
};
export const platforms = ["All platforms", "iOS", "Android"] as const;
export type Platform = (typeof platforms)[number];
export type Totals = { ios: number; android: number; expectedIos: number; expectedAndroid: number };
export type Result = Totals & {
  chartHours?: number;
  peak?: { start: number; views: number; opens: number; expected: number };
  at6?: number;
  at24?: number;
  minutes: number;
  views: number;
  unknown: number;
};
export const lagMinutes = 30;
export const minViews = 500;
export const minMinutes = 60;

// Keep signed platform differences until the entire selected window has
// been measured. A below-baseline platform cannot offset the other platform.
export function estimatedInstalls(ios: number, android: number, platform: Platform = "All platforms") {
  return (platform === "Android" ? 0 : Math.max(0, ios)) + (platform === "iOS" ? 0 : Math.max(0, android));
}

export function estimateForWindow(r: Totals & { views: number }, platform: Platform = "All platforms") {
  const ios = r.ios - r.expectedIos,
    android = r.android - r.expectedAndroid;
  const net = estimatedInstalls(ios, android, platform);
  return { ios, android, net, rate: (100 * net) / r.views };
}

export function conversion(r?: Result, platform: Platform = "All platforms") {
  if (!r || r.views < minViews || r.minutes < minMinutes) return;
  return estimateForWindow(r, platform);
}

const index = (t: number) => Math.floor(t / minute);

// A flat run is compacted only across consecutive observed minutes.
// A missed poll or a reset must never be treated as traffic in the next minute.
export function minuteDeltas(r: Reel, points: Reading[], visit: (m: number, n: number) => void) {
  const first = index(r.published!);
  let prev = first - 1,
    views = 0;
  for (const p of points) {
    const from = index(p.time),
      to = index(p.until ?? p.time);
    if (from < first) continue;
    if (from === prev + 1 && p.views >= views) visit(from, p.views - views);
    for (let m = from + 1; m <= to; m++) visit(m, 0);
    prev = to;
    views = p.views;
  }
}

// Estimate a platform-specific background from the same UTC hour on the
// preceding seven days. Only full observed hours count, including zeroes.
function market(report: Installs, country: string) {
  const start = index(report.start),
    length = index(report.end) - start;
  const array = () => new Float64Array(length + 1);
  const ios = array(),
    android = array(),
    unknown = array(),
    expectedIos = array(),
    expectedAndroid = array();
  const valid = new Uint8Array(length);
  for (const [a, b] of report.countryCoverage ? (report.countryCoverage[country] ?? []) : report.coverage)
    valid.fill(1, index(a) - start, index(b) - start);
  for (const c of report.counts) {
    if (c.country !== country) continue;
    const t = index(c.stamp * 1000) - start;
    if (t < 0 || t >= length) continue;
    (c.platform === "ios" ? ios : android)[t] += c.installs;
    unknown[t] += c.unknown;
  }
  const baseline = new Uint8Array(length);
  for (let t = 0; t < length; t += 60) {
    let days = 0,
      i = 0,
      a = 0;
    for (let d = 1; d <= 7; d++) {
      const prior = t - d * 1440;
      if (prior < 0 || valid.subarray(prior, prior + 60).includes(0)) continue;
      days++;
      for (let j = prior; j < prior + 60; j++) {
        i += ios[j];
        a += android[j];
      }
    }
    if (days < 3) continue;
    expectedIos.fill(i / (days * 60), t, t + 60);
    for (let j = t; j < Math.min(t + 60, length); j++)
      expectedAndroid[j] = androidBackground(country, start + j) ?? a / (days * 60);
    baseline.fill(1, t, t + 60);
  }
  const eligible = new Uint8Array(length);
  let consecutive = 0;
  for (let t = length - 1; t >= 0; t--) {
    consecutive = valid[t] && baseline[t] ? consecutive + 1 : 0;
    eligible[t] = Number(consecutive >= lagMinutes);
  }
  return {
    start,
    length,
    eligible,
    valid,
    totals: array(),
    weights: array(),
    metrics: { ios, android, unknown, expectedIos, expectedAndroid },
  };
}

export function impact(reels: Reel[], history: Reading[], report?: Installs) {
  const output = calculate(reels, history, report);
  // A settled Reel must still compete for overlapping opens on younger Reels.
  // Restore archived results only after calculating those shares.
  for (const r of reels) {
    if (r.finalImpact && r.published && matchesMarket(r.language, r.country)) output.set(r.id, r.finalImpact);
  }
  return output;
}

function calculate(reels: Reel[], history: Reading[], report?: Installs) {
  const output = new Map<string, Result>();
  const series = new Map<string, Reading[]>();
  for (const p of history) {
    if (!series.has(p.id)) series.set(p.id, []);
    series.get(p.id)!.push(p);
  }
  const countries = new Map<string, Reel[]>();
  for (const r of reels) {
    if (!r.published || !r.country) continue;
    const result: Result = {
      minutes: 0,
      views: 0,
      ios: 0,
      android: 0,
      unknown: 0,
      expectedIos: 0,
      expectedAndroid: 0,
    };
    output.set(r.id, result);
    const points = series.get(r.id) ?? [];
    for (const p of points) {
      const age = (p.time - r.published) / hour,
        last = ((p.until ?? p.time) - r.published) / hour;
      if (last >= 6 && age < 7) result.at6 ??= p.views;
      if (last >= 24 && age < 25) result.at24 ??= p.views;
    }
    if (!matchesMarket(r.language, r.country)) continue;
    if (!countries.has(r.country)) countries.set(r.country, []);
    countries.get(r.country)!.push(r);
  }
  if (!report || !report.coverage || report.end <= report.start) return output;
  for (const [country, posts] of countries) {
    if (!report.counts.some((c) => c.country === country)) continue;
    const { start, length, eligible, valid, totals, weights, metrics } = market(report, country);
    const deltas = new Float64Array(length);
    // Evaluate all competing Reels before applying dashboard filters.
    for (const r of posts) {
      const from = Math.max(0, index(r.published!) - start);
      const to = Math.min(length, index(r.published! + trackingWindow) - start);
      if (to <= from) continue;
      deltas.fill(-1, from, to);
      minuteDeltas(r, series.get(r.id) ?? [], (m, n) => {
        const t = m - start;
        if (t >= from && t < to) deltas[t] = n;
      });
      for (let t = from; t < to; t++) {
        if (deltas[t] < 0) eligible[t] = 0;
        else totals[t] += deltas[t];
      }
    }
    // A first open is split once across eligible views in the last 30 minutes.
    for (let t = 0; t < length; t++)
      if (eligible[t]) {
        weights[t] += totals[t];
        weights[t + lagMinutes] -= totals[t];
      }
    // Reserve the entire follow-up of each matched minute before checking
    // older chart intervals. A first open can only contribute once.
    const reserved = weights.slice();
    for (let t = 1; t < length; t++) reserved[t] += reserved[t - 1];
    matchSpikes(posts, series, output, start, valid, reserved, metrics, country);
    const keys = Object.keys(metrics) as (keyof typeof metrics)[];
    let running = 0;
    for (let t = 0; t < length; t++) {
      running += weights[t];
      for (const key of keys) {
        const arr = metrics[key];
        arr[t] = (t ? arr[t - 1] : 0) + (running > 0 ? arr[t] / running : 0);
      }
    }
    for (const r of posts) {
      const out = output.get(r.id)!;
      const recent: Parameters<typeof considerPeak>[1] = new Map();
      const first = index(r.published!) - start;
      let seen = 0;
      const part = {
        id: r.id,
        from: 0,
        views: 0,
        ios: 0,
        android: 0,
        unknown: 0,
        expectedIos: 0,
        expectedAndroid: 0,
      };
      minuteDeltas(r, series.get(r.id) ?? [], (m, n) => {
        const t = m - start;
        if (!eligible[t] || m >= index(r.published! + trackingWindow)) return;
        out.minutes++;
        out.views += n;
        const offset = (t - first) % 60;
        if (offset === 0 || part.from !== t - offset) {
          part.from = t - offset;
          part.views = 0;
          for (const key of keys) part[key] = 0;
          seen = 0;
        }
        seen++;
        part.views += n;
        if (n)
          for (const key of keys) {
            const arr = metrics[key];
            const credit = n * (arr[t + lagMinutes - 1] - (t ? arr[t - 1] : 0));
            out[key] += credit;
            part[key] += credit;
          }
        if (offset === 59 && seen === 60 && part.views >= minViews)
          considerPeak(out, recent, { ...part }, start);
      });
    }
  }
  return output;
}
