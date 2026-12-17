import { androidBackground } from "./markets";
import { hour, minute, trackingWindow, type Reel } from "./model";
import type { Reading, Result } from "./impact";

type Metrics = Pick<Result, "ios" | "android" | "expectedIos" | "expectedAndroid" | "unknown">;
type Span = { id: string; from: number; views: number };
const keys = ["ios", "android", "expectedIos", "expectedAndroid", "unknown"] as const;

// A chart has checkpoints at exact ages. Never interpret a collector outage,
// a single late lifetime counter, or a reset as a burst of new views.
function hours(r: Reel, points: Reading[], start: number) {
  const post = r.published!;
  const spans: Span[] = [];
  let previous = 0,
    lastAge = 0,
    lastViews = 0,
    invalid = false;
  const checkpoint = new Set<number>();
  for (const p of points) {
    const age = (p.time - post) / minute;
    if (age < 0 || age >= trackingWindow / minute) continue;
    if (age > 1440) break;
    if (p.views < lastViews) invalid = true;
    lastViews = p.views;
    if (Number.isInteger(age)) checkpoint.add(age);
    if (age === 0 || age % 60 !== 0) continue;
    const step = age === 60 ? 15 : age <= 720 ? 30 : 60;
    if (
      !invalid &&
      age === lastAge + 60 &&
      checkpoint.has(15) &&
      checkpoint.has(30) &&
      checkpoint.has(45) &&
      checkpoint.has(60) &&
      checkpoint.has(age - step)
    ) {
      spans.push({ id: r.id, from: Math.ceil((p.time - hour) / minute) - start, views: p.views - previous });
    }
    previous = p.views;
    lastAge = age;
    invalid = false;
  }
  return spans;
}

export function matchSpikes(
  posts: Reel[],
  series: Map<string, Reading[]>,
  output: Map<string, Result>,
  start: number,
  valid: Uint8Array,
  reserved: Float64Array,
  metrics: Record<keyof Metrics, Float64Array>,
  country: string,
) {
  const spans = posts.flatMap((r) => hours(r, series.get(r.id) ?? [], start));
  const totals = new Float64Array(valid.length);
  for (const { from, views } of spans)
    for (let t = Math.max(0, from); t < Math.min(valid.length, from + 60); t++) totals[t] += views;

  const recent = new Map<string, (Span & Metrics)[]>();
  for (const span of spans) {
    const { id, from, views } = span;
    if (
      from < 0 ||
      from + 60 > valid.length ||
      views <= 0 ||
      valid.subarray(from, from + 60).includes(0) ||
      reserved.subarray(from, from + 60).some((n) => n > 0)
    )
      continue;
    const prior: number[] = [];
    for (let d = 1; d <= 7; d++) {
      const t = from - d * 1440;
      if (t >= 0 && !valid.subarray(t, t + 60).includes(0)) prior.push(t);
    }
    if (prior.length < 3) continue;
    const part = { ...span, ios: 0, android: 0, expectedIos: 0, expectedAndroid: 0, unknown: 0 };
    // Every complete hour with views competes, including quieter intervals.
    // The eligibility threshold applies once per Reel, after summing hours.
    for (let m = 0; m < 60; m++) {
      const t = from + m,
        share = views / totals[t];
      part.ios += metrics.ios[t] * share;
      part.android += metrics.android[t] * share;
      part.unknown += metrics.unknown[t] * share;
      const fixed = androidBackground(country, start + t);
      if (fixed !== undefined) part.expectedAndroid += fixed * share;
      for (const p of prior) {
        part.expectedIos += (metrics.ios[p + m] * share) / prior.length;
        if (fixed === undefined) part.expectedAndroid += (metrics.android[p + m] * share) / prior.length;
      }
    }
    const out = output.get(id)!;
    out.chartHours = (out.chartHours ?? 0) + 1;
    out.minutes += 60;
    out.views += views;
    for (const key of keys) out[key] += part[key];
    considerPeak(out, recent, part, start);
  }
}

// Select the busiest three consecutive qualifying hours by views alone.
// The window is a subset of the main estimate, never an extra credit.
export function considerPeak(
  out: Result,
  recent: Map<string, (Span & Metrics)[]>,
  part: Span & Metrics,
  start: number,
) {
  const { id, from } = part;
  const trio = [...(recent.get(id) ?? []).slice(-2), part];
  recent.set(id, trio);
  if (trio.length !== 3 || from - trio[0].from !== 120) return;
  const total = trio.reduce((s, p) => s + p.views, 0);
  if (total <= (out.peak?.views ?? 0)) return;
  const opens = trio.reduce((s, p) => s + p.ios + p.android, 0);
  const expected = trio.reduce((s, p) => s + p.expectedIos + p.expectedAndroid, 0);
  out.peak = { start: (start + trio[0].from) * minute, views: total, opens, expected };
}
