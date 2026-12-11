import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { analyticsSnapshot } from "./analytics-snapshot";
import { parisDatetimeToDate } from "./app-analytics-time";
import { getVersyAcquisitionFacts } from "./mobile-app-analytics";
import { organicDays, roasDays, VERSY_META_BRAZIL_CAMPAIGN, VERSY_META_FRANCE_V2_CAMPAIGN, VERSY_META_SPAIN_CAMPAIGN } from "./versy-meta-roas";
import { campaignTransactionProceeds, fetchVersyCampaignLedger } from "./versy-meta-roas-queries";
import { DAYS, type Campaign, type Report } from "./versy-acquisition-report";
import { buildTrend, fetchCohorts, fetchDelivery, fetchExchangeRates, fetchTrackedAdSetDelivery, shift, type Cohort, type MetaDelivery } from "./versy-meta-delivery";
import { buildVersyWeeklyMetaRoas, versyDay8Attribution } from "./versy-weekly-meta-roas";

const REFRESH_MS = 300_000;

// Last verified AppSprint inventory, also used during a Meta authorization outage.
const knownCampaigns: Campaign[] = [
  ["120255033133290450", "US - Web Trials - Versy - Maximize"],
  ["120255309089760450", "US - Trials - Versy"],
  ["120255328753620450", "FR - iOS - Trials - Versy"],
  ["120255328782510450", "DE - Trials - Versy"],
  ["120255385345590450", "FR - Qualified Trials (2h) - Versy"],
  ["120255534469740450", "FR - iOS - Initial Conv (30m) - Versy"],
  ["120255552638450450", "FR - Android - Initial Conv (30m) - Versy"],
  [VERSY_META_SPAIN_CAMPAIGN.id, VERSY_META_SPAIN_CAMPAIGN.name],
  ["120255581722590450", "FR - iOS - Initial Conv - Versy"],
  [VERSY_META_FRANCE_V2_CAMPAIGN.id, VERSY_META_FRANCE_V2_CAMPAIGN.name],
  [VERSY_META_BRAZIL_CAMPAIGN.id, VERSY_META_BRAZIL_CAMPAIGN.name],
].map(([id, label]) => ({ id, label, country: label.slice(0, 2), platform: label.includes("Android") ? "android" : "ios" }));

async function sideReport(now: Date, today: string) {
  // The local dashboards can share the producer's atomically replaced snapshot.
  const file = process.env.VERSY_ACQUISITION_SNAPSHOT || (process.env.NODE_ENV !== "production"
    ? path.resolve(process.cwd(), "../apps/versy-app/analytics-dashboard/.cache/snapshot.json") : null);
  if (!file) return null;
  try {
    const data = JSON.parse(await readFile(file, "utf8")) as {
      schema: number; today: string; updatedAt: string; metaUpdatedAt: string | null; metaError: string | null;
      cohorts: Cohort[];
    } & Pick<MetaDelivery, "metaThrough" | "totals" | "markets">;
    if (data.schema !== 2 || data.today !== today || !(now.getTime() - Date.parse(data.updatedAt) < 600_000)) return null;
    const verifiedAt = Date.parse(data.metaUpdatedAt ?? "");
    const delivery = data.metaThrough && Number.isFinite(verifiedAt) ? {
      totals: data.totals, markets: data.markets, metaThrough: data.metaThrough, verifiedAt, snapshotUpdatedAt: data.metaUpdatedAt ?? undefined,
      stale: Boolean(data.metaError),
    } : null;
    return { delivery, cohorts: data.cohorts, snapshotUpdatedAt: data.updatedAt };
  } catch { return null; }
}

export async function getVersyMetaRoas({ refresh = false } = {}): Promise<Report> {
  const now = new Date();
  const ledgerDays = roasDays(now);
  const days = ledgerDays.slice(-DAYS), since = days[0].date, today = days.at(-1)!.date;
  const from = parisDatetimeToDate(`${since}T00:00`).toISOString();
  const local = !refresh && (process.env.VERSY_ACQUISITION_SNAPSHOT || !process.env.META_ACCESS_TOKEN?.trim())
    ? await sideReport(now, today) : null;
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  const load = <T>(promise: Promise<T>) => refresh ? promise : promise.catch(() => null);
  const deliveryWork = load(local?.delivery ? Promise.resolve(local.delivery) : fetchDelivery(shift(today, -29), today));
  const tablesWork = deliveryWork.then(delivery => {
    const inventory = new Map(knownCampaigns.map(c => [c.id, c]));
    for (const r of delivery?.totals ?? []) inventory.set(r.cid, { id: r.cid, label: r.campaign, country: r.targetMarket, platform: r.platform });
    const campaigns = [...inventory.values()];
    const inventoryKey = campaigns.map(c => `${c.id}:${c.country}:${c.platform}`).sort().join(",");
    return load(analyticsSnapshot(`versy-roas-paris-ledger-v2:${today}:${inventoryKey}`, async () => {
      if (!key) throw new Error("Superwall unavailable");
      return { parts: await Promise.all(([51393, 58115] as const).map(async app => {
        const selected = campaigns.filter(c => (c.platform === "android") === (app === 58115));
        const markets = [...new Set(selected.map(c => c.country))].map(code => ({ code, campaigns: selected.filter(c => c.country === code) }));
        const [ledger, facts] = await Promise.all([fetchVersyCampaignLedger(key, ledgerDays, now.toISOString(), fetch, app),
          getVersyAcquisitionFacts(from, now.toISOString(), app)]);
        const asOf = now.getTime();
        return {
          proceeds: campaignTransactionProceeds(ledger, days, asOf, markets).data,
          day8: versyDay8Attribution(ledger, ledgerDays, asOf),
          organic: organicDays(facts.installs, facts.events, facts.attributes, days, asOf, markets),
        };
      })) };
    }, { maxAgeMs: REFRESH_MS })).then(tables => ({ campaigns, tables }));
  });
  const [delivery, { campaigns, tables }, chart, fx, adSets] = await Promise.all([
    deliveryWork, tablesWork,
    load(analyticsSnapshot(`versy-roas-paris-cohort-usd-v1:${today}`, async () => {
      if (!key) throw new Error("Superwall unavailable");
      return { rows: await fetchCohorts(key, since) };
    }, { maxAgeMs: REFRESH_MS })),
    load(analyticsSnapshot(`versy-roas-paris-fx-v2:${today}`, async () => ({ rates: await fetchExchangeRates(ledgerDays[0].date, today) }),
      { maxAgeMs: REFRESH_MS })),
    fetchTrackedAdSetDelivery(ledgerDays[0].date, today).catch(() => null),
  ]);
  const toEur = (usd: number | null, day: string) => usd == null || !fx?.rates[day] ? null : usd / fx.rates[day];
  const cohorts = chart && fx ? chart.rows.map(row => ({ ...row, booked: row.booked / fx.rates[row.day] })) : local?.cohorts ?? [];
  const proceeds = tables?.parts.map(p => new Map(p.proceeds.map(point => [point.x, point.values])));
  const spend = new Map((delivery?.totals ?? []).map(row => [`${row.cid}:${row.day}`, row.spend]));
  const metaStale = !delivery || ("stale" in delivery && Boolean(delivery.stale)) || now.getTime() - delivery.verifiedAt > REFRESH_MS;
  if (refresh && (metaStale || delivery?.metaThrough !== today)) throw new Error("AppSprint Meta delivery was not refreshed");
  const stamps = [tables?.snapshotUpdatedAt, chart?.snapshotUpdatedAt ?? local?.snapshotUpdatedAt, delivery?.snapshotUpdatedAt, fx?.snapshotUpdatedAt];
  const snapshotUpdatedAt = stamps.every((s): s is string => !!s) ? stamps.sort()[0] : undefined;
  return {
    days, snapshotUpdatedAt, metaStale, tablesAvailable: !!delivery,
    weeklyD8: buildVersyWeeklyMetaRoas({ asOf: now.getTime(), days: ledgerDays, campaigns,
      meta: delivery ? { ...delivery, stale: metaStale } : null,
      adSetSpend: adSets ? { ...adSets, stale: now.getTime() - adSets.verifiedAt > REFRESH_MS } : null,
      ledgers: tables?.parts, rates: fx?.rates }),
    metaUpdatedAt: delivery ? new Date(delivery.verifiedAt).toISOString() : undefined,
    campaigns: campaigns.map(c => ({
      ...c, values: Object.fromEntries(days.map(({ date }) => {
        const ledger = proceeds?.[c.platform === "android" ? 1 : 0];
        const hasSpend = delivery && date <= delivery.metaThrough;
        return [date, {
          spend: hasSpend ? spend.get(`${c.id}:${date}`) ?? 0 : null,
          spendIncomplete: !hasSpend || (metaStale && date === delivery.metaThrough),
          proceeds: toEur(ledger ? ledger.get(date)?.[c.id]?.y ?? 0 : null, date),
        }];
      })),
    })),
    organic: tables?.parts.map(p => Object.fromEntries(Object.entries(p.organic).map(([code, rows]) =>
      [code, Object.fromEntries(Object.entries(rows).map(([day, metric]) => [day, { ...metric, proceeds: toEur(metric.proceeds, day) }]))]))) ?? [],
    trend: buildTrend(today, cohorts, delivery?.totals ?? [], delivery?.markets ?? [], delivery?.metaThrough ?? null, metaStale),
  };
}
