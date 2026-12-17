import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { blendedCohortQuery } from "./versy-blended-cohorts";
import { multiple, type TrendPoint } from "./versy-acquisition-report";
import { VERSY_META_TRACKED_AD_SETS } from "./versy-meta-roas";

export type Delivery = { day: string; cid: string; campaign: string; targetMarket: string; platform: string; spend: number; market?: string };
export type Cohort = { day: string; country: string; installs: number; missing_money: number; booked: number };
export type MetaDelivery = { totals: Delivery[]; markets: Delivery[]; metaThrough: string; verifiedAt: number };
export type AdSetDelivery = { rows: { id: string; day: string; spend: number }[]; metaThrough: string; stale?: boolean };
export const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);

export async function loadCampaignDelivery(since: string, today: string) {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  const load = async (byCountry: boolean) => {
    if (!token) throw new Error("AppSprint Meta token unavailable");
    const url = new URL("https://graph.facebook.com/v25.0/act_1511233599015794/insights");
    url.search = new URLSearchParams({ fields: "date_start,campaign_id,campaign_name,account_currency,spend",
      level: "campaign", time_increment: "1", limit: "500", time_range: JSON.stringify({ since, until: today }),
      ...(byCountry ? { breakdowns: "country" } : {}) }).toString();
    const rows: Delivery[] = [];
    const seenCursors = new Set<string>();
    const seenRows = new Set<string>();
    while (true) {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(25000) });
      const page = await response.json();
      if (!response.ok) throw new Error(`AppSprint Meta delivery unavailable (HTTP ${response.status}, code ${Number(page.error?.code) || "unknown"})`);
      if (!Array.isArray(page.data)) throw new Error("Incomplete Meta delivery");
      for (const r of page.data) {
        if (!/\bversy\b/i.test(r.campaign_name)) continue;
        if (r.account_currency !== "EUR" || !r.campaign_id || !/^\d{4}-\d{2}-\d{2}$/.test(r.date_start)
          || r.date_start < since || r.date_start > today || r.spend == null || r.spend === "" || !Number.isFinite(Number(r.spend)) || Number(r.spend)<0) throw new Error("Invalid Meta delivery");
        const rowKey = `${r.date_start}:${r.campaign_id}:${r.country ?? ""}`;
        if (seenRows.has(rowKey)) throw new Error("Duplicate Meta delivery");
        seenRows.add(rowKey);
        rows.push({ day: r.date_start, cid: r.campaign_id, campaign: r.campaign_name, spend: Number(r.spend),
          targetMarket: /^[A-Z]{2}(?=\s*-)/.exec(r.campaign_name)?.[0] ?? "ZZ",
          platform: /\bandroid\b/i.test(r.campaign_name) ? "android" : "ios", market: r.country?.toUpperCase() });
      }
      if (!page.paging?.next) return rows;
      const after = page.paging.cursors?.after;
      if (!after || seenCursors.has(after)) throw new Error("Incomplete Meta pagination");
      url.searchParams.set("after", after);
      seenCursors.add(after);
    }
  };
  const [totals, markets] = await Promise.all([load(false), load(true)]);
  return { totals, markets, metaThrough: today, verifiedAt: Date.now() };
}

export async function fetchDelivery(since: string, today: string) {
  // A stable key lets a failed refresh retain verified days across midnight.
  return analyticsSnapshot("versy-eur-meta-delivery-v1", () => loadCampaignDelivery(since, today), { maxAgeMs: 300000 });
}

export async function fetchTrackedAdSetDelivery(since: string, today: string) {
  const token = process.env.META_ACCESS_TOKEN?.trim();
  return analyticsSnapshot("versy-meta-tracked-ad-set-spend-v1", async (): Promise<AdSetDelivery & { verifiedAt: number }> => {
    if (!token) throw new Error("AppSprint Meta token unavailable");
    const results = await Promise.all(VERSY_META_TRACKED_AD_SETS.map(async set => {
      const url = new URL(`https://graph.facebook.com/v25.0/${set.id}/insights`);
      url.search = new URLSearchParams({ fields: "date_start,campaign_id,adset_id,account_currency,spend", level: "adset",
        time_increment: "1", limit: "100", time_range: JSON.stringify({ since, until: today }) }).toString();
      const result = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(25000) });
      if (!result.ok) throw new Error(`Meta ad set spend unavailable (HTTP ${result.status})`);
      const page = await result.json() as { data?: { adset_id: string; campaign_id: string; account_currency: string; date_start: string; spend: string }[]; paging?: { next?: string } };
      if (!Array.isArray(page.data) || page.paging?.next) throw new Error("Incomplete Meta ad set delivery");
      const dates = new Set<string>();
      return page.data.map(row => {
        const day = row.date_start;
        const spend = Number(row.spend);
        if (row.adset_id !== set.id || row.campaign_id !== set.parentId || row.account_currency !== "EUR" ||
            typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day < since || day > today || dates.has(day) ||
            row.spend == null || row.spend === "" || !Number.isFinite(spend) || spend < 0) throw new Error("Invalid Meta ad set spend");
        dates.add(day);
        return { id: set.id, day, spend };
      });
    }));
    return { rows: results.flat(), metaThrough: today, verifiedAt: Date.now() };
  }, { maxAgeMs: 300000 });
}

export async function fetchExchangeRates(since: string, today: string): Promise<Record<string, number>> {
  const url = new URL("https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A");
  url.search = new URLSearchParams({ startPeriod: shift(since, -8), endPeriod: today, format: "csvdata" }).toString();
  const fx = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(20000) });
  if (!fx.ok) throw new Error("Unavailable exchange rates");
  const [header, ...lines] = (await fx.text()).trim().split(/\r?\n/);
  const fields = header.split(",");
  const rates = new Map(lines.map(line => {
    const cols = line.split(",");
    return [cols[fields.indexOf("TIME_PERIOD")], Number(cols[fields.indexOf("OBS_VALUE")])] as const;
  }));
  let last = 0;
  for (let day = shift(since, -8); day <= today; day = shift(day, 1)) {
    last = rates.get(day) || last;
    if (day >= since && last <= 0) throw new Error("Missing exchange rate");
    rates.set(day, last);
  }
  return Object.fromEntries(rates);
}

export async function fetchCohorts(key: string, since: string): Promise<Cohort[]> {
  const data = await fetch("https://api.superwall.com/v2/organizations/25476/query", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "text/plain" },
    cache: "no-store", body: blendedCohortQuery(since), signal: AbortSignal.timeout(60000),
  });
  if (!data.ok) throw new Error(`Unavailable cohort proceeds (${data.status})`);
  const result = await data.json();
  if (result.exception || !Array.isArray(result.data) || result.rows !== result.data.length || result.rows >= 50000) throw new Error("Incomplete cohort proceeds");
  return result.data.map((row: Cohort & { booked_usd: string }) => ({ day: row.day, country: row.country,
    installs: Number(row.installs), missing_money: Number(row.missing_money), booked: Number(row.booked_usd) }));
}

export function buildTrend(today: string, cohorts: Cohort[], totals: Delivery[], markets: Delivery[], through: string | null, stale: boolean) {
  const countrySpendCents = new Map<string, number>();
  for (const row of markets) {
    const key = `${row.day}:${row.cid}`;
    countrySpendCents.set(key, (countrySpendCents.get(key) ?? 0) + Math.round(row.spend * 100));
  }
  // Meta can publish campaign totals before the country breakdown catches up.
  const incompleteCountryDays = new Set(totals.filter(row =>
    Math.abs(Math.round(row.spend * 100) - (countrySpendCents.get(`${row.day}:${row.cid}`) ?? 0)) > 2
  ).map(row => row.day));
  const codes = new Set(["all", "BR", ...cohorts.map(r => r.country), ...markets.map(r => r.market ?? "ZZ")]);
  const trend: Record<string, TrendPoint[]> = {};
  for (const code of codes) {
    const ads = code === "all" ? totals : markets.filter(r => r.market === code);
    const rows = code === "all" ? cohorts : cohorts.filter(r => r.country === code);
    trend[code] = Array.from({ length: 21 }, (_, i) => {
      const date = shift(today, i - 20);
      const installs = rows.filter(r => r.day === date);
      const spend = through && date <= through ? ads.reduce((sum, r) => r.day === date ? sum + r.spend : sum, 0) : null;
      const proceeds = installs.length && !installs.some(r => r.missing_money > 0) ? installs.reduce((n, r) => n + r.booked, 0) : null;
      const incomplete = !through || date > through || (stale && date === through) || (code !== "all" && incompleteCountryDays.has(date));
      return { date, spend, proceeds, roas: incomplete ? null : multiple({ spend, proceeds }), incomplete };
    });
  }
  return trend;
}
