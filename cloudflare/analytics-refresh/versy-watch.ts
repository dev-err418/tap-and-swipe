import type { DurableObjectStorage } from "@cloudflare/workers-types";

const minute = 60_000, hour = 60 * minute, day = 24 * hour;
const platforms = ["ios", "android"] as const;
type Platform = typeof platforms[number];
const metrics = ["net_proceeds_usd", "billed_transactions", "trial_starts", "upfront_purchases", "trial_conversions", "refunds"] as const;
type Metrics = Record<typeof metrics[number], number>;
type Sample = { at: number; ios: Metrics; android: Metrics };
type Config = { start: number; common: string; first: string; daily: string; watch: string; background: string };
type Check = { id: string; checkAt: string; title: string; action: string };
type Signal = { at: number; reason: string; key: string };
type Window = { minutes: number; ios: Metrics; android: Metrics };
type Summary = {
  observedAt: string; windows: Window[];
  sevenDayHourlyMean: Record<Platform, Metrics>;
  todayUTC: Record<Platform, Metrics>;
};
export type WatchState = { summary?: Summary; signals: Signal[]; failureSince?: number };
const iso = (at: number) => new Date(at).toISOString();
const date = (at: number) => iso(at).slice(0, 10);
const offset = new Intl.DateTimeFormat("en", { timeZone: "Europe/Lisbon", timeZoneName: "longOffset" });

export function watchConfig(raw?: string): Config | undefined {
  if (!raw) return;
  try {
    const { start, common, first, daily, watch, background } = JSON.parse(raw);
    if (Number.isSafeInteger(start) && start > 0 && [common, first, daily, watch, background].every(v => typeof v === "string" && v.trim()))
      return { start, common, first, daily, watch, background };
  } catch { /* Leave existing checks available if the optional configuration is malformed. */ }
}

function morning(now: number) {
  const local = date(now) + "T09:00:00";
  const zone = offset.formatToParts(Date.parse(local + "Z")).find(p => p.type === "timeZoneName")?.value;
  return Date.parse(local + (zone?.replace(/^GMT/, "") || "Z"));
}

export function watchChecks(config: Config, state: WatchState, now: number, requested?: string) {
  const checks: Check[] = [];
  function add(kind: string, at: number, title: string, task: string, lifetime: number) {
    const id = "watch-" + kind + "-" + at;
    if (at < config.start || at < now - 7 * day || (at <= now - lifetime && requested !== id)) return;
    const context = [config.common, task, config.background];
    if (state.failureSince) context.push("Relevés interrompus depuis " + iso(state.failureSince) + ". Vérifier la source.");
    if (state.summary) context.push(JSON.stringify(state.summary));
    checks.push({ id, checkAt: iso(at), title, action: context.join("\n\n") });
  }
  add("first", config.start, "Versy · Première analyse", config.first + "\n" + config.daily + "\n" + config.watch, day);
  // Keep old IDs retrievable across a date or hour boundary without replaying missed hourly scans.
  const current = Math.floor(now / hour) * hour;
  const match = requested?.match(/^watch-(hour|daily)-(\d{13})$/);
  const requestedAt = match ? Number(match[2]) : 0;
  const times = new Set([current, current + hour, morning(now), morning(now + day)]);
  if (now < morning(now)) times.add(morning(now - day));
  if (requestedAt && requestedAt <= now && requestedAt % hour === 0) times.add(requestedAt);
  for (const at of times) {
    if (at < config.start + 30 * minute || at > now + day) continue;
    if (at === morning(at)) add("daily", at, "Versy · Bilan et A/B tests", config.daily + "\n" + config.watch, day);
    else add("hour", at, "Versy · Veille des revenus", config.watch, hour);
  }
  for (const signal of state.signals) {
    add("signal", signal.at, "Versy · Variation à vérifier", signal.reason + "\n" + config.watch, hour);
  }
  return checks;
}

function numbers(get: (key: keyof Metrics) => number): Metrics {
  return Object.fromEntries(metrics.map(key => [key, Math.round(get(key) * 100) / 100])) as Metrics;
}

export function parseTotals(payload: unknown, now: number) {
  const rows = (payload as { rows?: Record<string, unknown>[] })?.rows;
  if (!Array.isArray(rows) || rows.length > 8) throw new Error("Missing billing data");
  const totals = new Map<string, Metrics>();
  for (const row of rows) {
    const key = String(row.day);
    if (key < date(now - 7 * day) || key > date(now) || totals.has(key)) throw new Error("Invalid billing date");
    totals.set(key, numbers(k => {
      const value = row[k];
      if ((typeof value !== "number" && typeof value !== "string") || !String(value).trim() || !Number.isFinite(Number(value)))
        throw new Error("Incomplete billing data");
      return Number(value);
    }));
  }
  return totals;
}

type Totals = Record<Platform, Map<string, Metrics>>;
export function summarize(now: number, history: Sample[], totals: Totals): Summary {
  const today = date(now);
  const mean = (p: Platform) => numbers(k => [...totals[p]].reduce((n, [d, v]) => d < today ? n + v[k] : n, 0) / 168);
  const current = (p: Platform) => totals[p].get(today) ?? numbers(() => 0);
  const windows: Window[] = [];
  for (const length of [10 * minute, hour, 6 * hour, day]) {
    const past = history.find(s => Math.abs(now - s.at - length) < 4 * minute);
    if (!past) continue;
    // Subtract only the partial first UTC day, including all subsequent dates across midnight.
    const delta = (p: Platform) => numbers(k => [...totals[p]].reduce((n, [d, v]) =>
      d >= date(past.at) ? n + v[k] : n, -past[p][k]));
    windows.push({ minutes: Math.round((now - past.at) / minute), ios: delta("ios"), android: delta("android") });
  }
  return { observedAt: iso(now), windows, sevenDayHourlyMean: { ios: mean("ios"), android: mean("android") },
    todayUTC: { ios: current("ios"), android: current("android") } };
}

export function detect(summary: Summary) {
  for (const w of summary.windows) {
    for (const p of platforms) {
      const { net_proceeds_usd: net, billed_transactions: paid, refunds } = w[p];
      const expected = summary.sevenDayHourlyMean[p].net_proceeds_usd * w.minutes / 60;
      const label = p + " · " + w.minutes + " min · " + net + " USD";
      if (w.minutes < 65 && net >= Math.max(100, 3 * expected) && paid >= 3)
        return { key: p + "-up", reason: label + " · pic potentiel" };
      if (w.minutes < 65 && net <= -50 && refunds >= 2)
        return { key: p + "-refunds", reason: label + " · remboursements groupés" };
      if (w.minutes > 350 && w.minutes < 370 && expected >= 120 && net < expected * 0.25)
        return { key: p + "-slow", reason: label + " · ralentissement possible, contrôler la saisonnalité" };
    }
  }
}

export async function sampleRevenue(storage: DurableObjectStorage, now: number, read: (query: object) => Promise<unknown>) {
  const state = await storage.get<WatchState>("watch") ?? { signals: [] };
  const history = await storage.get<Sample[]>("samples") ?? [];
  if (history.length && now - history[history.length - 1].at < 8 * minute) return state;
  try {
    const [ios, android] = await Promise.all(platforms.map(async platform => parseTotals(await read({
      kind: "query", platform, view: "subscriptions", from: date(now - 7 * day), to: date(now + day), group_by: ["day"],
    }), now)));
    if (!ios.size && !android.size) throw new Error("Both feeds empty");
    for (const p of platforms) {
      const feed = p === "ios" ? ios : android;
      if (history.some(s => s[p].billed_transactions > 0 && !feed.has(date(s.at))))
        throw new Error("Missing previously observed charges");
    }
    const summary = summarize(now, history, { ios, android });
    state.summary = summary;
    delete state.failureSince;
    const signals = state.signals.filter(s => now - s.at < 7 * day);
    const signal = detect(summary);
    if (signal && now % hour >= 5 * minute && now % hour < 55 * minute &&
        !signals.some(s => now - s.at < 2 * hour && s.key === signal.key))
      signals.push({ at: now, ...signal });
    state.signals = signals;
    const samples = [...history.filter(s => s.at > now - day), { at: now, ...summary.todayUTC }];
    await storage.put({ watch: state, samples });
  } catch {
    state.failureSince ??= now;
    await storage.put("watch", state);
    console.warn("versy_revenue_sample_unavailable");
  }
  return state;
}
