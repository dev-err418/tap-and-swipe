import "server-only";
import { z } from "zod";
import { analyticsSnapshot } from "../analytics-snapshot";
import { fetchExchangeRates, loadCampaignDelivery } from "../versy-meta-delivery";
import { dashboardSnapshot, datesFor, parisDay, shift, type Snapshot } from "./report";
import { reportSql } from "./queries";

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

async function query<T>(key: string, sql: string, schema: z.ZodType<T>) {
  const response = await fetch("https://api.superwall.com/v2/organizations/25476/query", {
    method: "POST",
    headers: { Authorization: "Bearer " + key, "Content-Type": "text/plain" },
    body: sql,
    cache: "no-store",
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok) throw new Error("Superwall unavailable");
  const result = await response.json();
  if (
    result.exception ||
    !Array.isArray(result.data) ||
    !result.rows ||
    result.rows !== result.data.length ||
    result.rows >= 50000
  )
    throw new Error("Incomplete Superwall response");
  return z.array(schema).parse(result.data);
}

async function load(): Promise<Snapshot> {
  const time = Date.now(),
    today = parisDay(time);
  const historyStart = shift(today, -60);
  const start = shift(datesFor(time, "mature")[0], -7);
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) throw new Error("Superwall unavailable");
  // Fetch one coherent snapshot. Never mix cached Meta spend with fresh proceeds.
  const [meta, rates, cohorts, sessions] = await Promise.all([
    loadCampaignDelivery(historyStart, today),
    fetchExchangeRates(historyStart, today),
    query(key, reportSql(historyStart), cohort),
    query(key, reportSql(historyStart, { start, end: today }), activity).catch(() => undefined),
  ]);
  if (
    today !== parisDay(Date.now()) ||
    cohorts.some((r) => !(rates[r.date] > 0)) ||
    !cohorts.some((r) => r.date >= shift(today, -1))
  )
    throw new Error("Incomplete reporting dates");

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
  return { time, historyStart, delivery, rates, cohorts, activity: sessions, incomplete };
}

const snapshotKey = "versy-meta-ads-v1";

export async function savedMetaAds() {
  const saved = await analyticsSnapshot.peek<Snapshot>(snapshotKey);
  if (saved && parisDay(saved.time) === parisDay(Date.now())) return dashboardSnapshot(saved);
}

export async function getMetaAds(refresh: boolean) {
  const now = Date.now();
  // A failed refresh returns the previous private snapshot with its original timestamp.
  const maxAgeMs = refresh ? 0 : 300000;
  const snapshot = await analyticsSnapshot(snapshotKey, load, { maxAgeMs });
  const stale =
    now - snapshot.time > 600000 ||
    parisDay(now) !== parisDay(snapshot.time) ||
    Date.parse(snapshot.snapshotUpdatedAt ?? "") < now - maxAgeMs;
  return { snapshot: dashboardSnapshot(snapshot), stale };
}
