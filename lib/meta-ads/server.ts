import "server-only";
import { z } from "zod";
import { analyticsSnapshot } from "../analytics-snapshot";
import { fetchExchangeRates, loadCampaignDelivery } from "../versy-meta-delivery";
import { dashboardSnapshot, datesFor, parisDay, shift, type Snapshot } from "./report";
import { queryVersyCohorts as query } from "../versy-cohort-query";
import { liveCohortSql, reportSql } from "./queries";

const count = z.number().int().nonnegative();
const row = z.object({ platform: z.enum(["ios", "android"]), date: z.iso.date(), country: z.string() });
const cohort = row
  .extend({
    channel: z.string().regex(/^(organic|apple|unknown|[0-9]+)$/),
    installs: count,
    trials: count,
    starts: count,
    paid: count,
    converted: count,
    missingMoney: count,
    net: z.number(),
    convertedNet: z.number(),
  })
  .refine(
    (r) =>
      r.installs >= r.starts &&
      r.starts >= r.trials &&
      r.trials >= r.converted &&
      r.paid >= r.converted &&
      r.paid <= r.installs,
  );
const activity = row.extend({ active: count, paidRetained: count, incomplete: count });

const historyKey = "versy-meta-ads-history-v1";
const snapshotKey = "versy-meta-ads-v1";
const maxHistoryAge = 30 * 60_000;

function deliveryRows(meta: Awaited<ReturnType<typeof loadCampaignDelivery>>) {
  const delta = new Map<string, number>();
  for (const [rows, sign] of [
    [meta.totals, 1],
    [meta.markets, -1],
  ] as const) {
    for (const r of rows) {
      const id = r.day + "/" + r.cid;
      delta.set(id, (delta.get(id) ?? 0) + sign * Math.round(r.spend * 100));
    }
  }
  const incomplete = [...delta].filter(([, cents]) => Math.abs(cents) > 2).map(([id]) => id);
  // A missing breakdown has no country row to flag. Preserve the previous report.
  const keys = new Set(meta.markets.map((r) => r.day + "/" + r.cid));
  if (incomplete.some((id) => !keys.has(id))) throw new Error("Missing country delivery");
  const delivery = meta.markets.map((r) => ({
    date: r.day,
    id: r.cid,
    name: r.campaign,
    spend: r.spend,
    country: r.market ?? "ZZ",
    platform: /android/i.test(r.campaign) ? ("android" as const) : ("ios" as const),
  }));
  return { delivery, incomplete };
}

function apiKey() {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) throw new Error("Superwall unavailable");
  return key;
}

function checkDates(snapshot: Snapshot) {
  const today = parisDay(snapshot.time);
  if (today !== parisDay(Date.now()) ||
    snapshot.cohorts.some(r => !(snapshot.rates[r.date] > 0) || r.date > today || r.date < snapshot.historyStart) ||
    !snapshot.cohorts.some(r => r.date >= shift(today, -1))) throw new Error("Incomplete reporting dates");
  return snapshot;
}

// Only the scheduler and cold starts perform the historical scans. Keep this
// separate from the page cache so a busy dashboard never extends its lifetime.
async function loadHistory(): Promise<Snapshot> {
  const time = Date.now(), today = parisDay(time);
  const historyStart = shift(today, -60);
  const start = shift(datesFor(time, "mature")[0], -7);
  const key = apiKey();
  const [meta, rates, cohorts, sessions] = await Promise.all([
    loadCampaignDelivery(historyStart, today),
    fetchExchangeRates(historyStart, today),
    query(key, reportSql(historyStart), cohort),
    query(key, reportSql(historyStart, { start, end: today }), activity),
  ]);
  return checkDates({ time, historyStart, ...deliveryRows(meta), rates, cohorts, activity: sessions });
}

export function refreshMetaHistory() {
  return analyticsSnapshot(historyKey, loadHistory, { maxAgeMs: 0 });
}

async function load(): Promise<Snapshot> {
  const time = Date.now(), today = parisDay(time);
  const history = await analyticsSnapshot.peek<Snapshot>(historyKey);
  if (!history || parisDay(history.time) !== today || time - history.time >= maxHistoryAge) {
    const full = await refreshMetaHistory();
    if (parisDay(full.time) !== today || time - full.time >= maxHistoryAge) throw new Error("History refresh failed");
    return full;
  }

  // Re-read every install day that can still receive a payment today.
  // Elapsed hours account for DST. Spend is reported by Paris calendar day.
  const since = parisDay(time - 8 * 86400000);
  const [meta, live] = await Promise.all([
    loadCampaignDelivery(today, today),
    query(apiKey(), liveCohortSql(history.historyStart, since), cohort),
  ]);
  return checkDates(mergeLive(history, time, deliveryRows(meta), live));
}

export function mergeLive(history: Snapshot, time: number,
  spend: Pick<Snapshot, "delivery" | "incomplete">, live: Snapshot["cohorts"]): Snapshot {
  const today = parisDay(time);
  const since = parisDay(time - 8 * 86400000);
  if (parisDay(history.time) !== today || live.some(r => r.date < since || r.date > today)
    || spend.delivery.some(r => r.date !== today)) throw new Error("Invalid live window");
  return {
    time, historyStart: history.historyStart, rates: history.rates, activity: history.activity,
    delivery: [...history.delivery.filter(r => r.date < today), ...spend.delivery],
    incomplete: [...history.incomplete.filter(id => !id.startsWith(today + "/")), ...spend.incomplete],
    cohorts: [...history.cohorts.filter(r => r.date < since), ...live],
  };
}

async function newestSaved() {
  const [page, history] = await Promise.all([snapshotKey, historyKey].map(k => analyticsSnapshot.peek<Snapshot>(k)));
  return history && (!page || history.time > page.time) ? history : page;
}

export async function savedMetaAds() {
  const saved = await newestSaved();
  if (saved && parisDay(saved.time) === parisDay(Date.now())) return dashboardSnapshot(saved);
}

export async function getMetaAds(refresh: boolean) {
  const now = Date.now();
  const maxAgeMs = refresh ? 0 : 300000;
  const snapshot = await analyticsSnapshot(snapshotKey, load, { maxAgeMs }).catch(() => undefined);
  const stale = !snapshot || now - snapshot.time > 600000 ||
    parisDay(now) !== parisDay(snapshot.time) || Date.parse(snapshot.snapshotUpdatedAt ?? "") < now - maxAgeMs;
  const result = stale ? await newestSaved() : snapshot;
  if (!result) throw new Error("Meta ads unavailable");
  return { snapshot: dashboardSnapshot(result), stale };
}
