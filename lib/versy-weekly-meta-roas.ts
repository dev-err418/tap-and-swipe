import { parisDatetimeToDate } from "./app-analytics-time";
import { overlapsGap, type Campaign } from "./versy-acquisition-report";
import { latestCampaignTransactions, type CampaignTransaction } from "./versy-meta-roas-queries";
import { VERSY_META_FRANCE_V2_CAMPAIGN, VERSY_META_TRACKED_AD_SETS, type RoasDay } from "./versy-meta-roas";
import type { AdSetDelivery } from "./versy-meta-delivery";

const DAY_MS = 86_400_000;
const OBSERVATION_MS = 8 * DAY_MS;
const shiftDate = (date: string, days: number) => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

type Amount = { spendEur: number | null; proceedsEur: number | null; roas: number | null };
type Week = { from: string; through: string; attributionGap: boolean };
type WeeklyRow = {
  id: string; parentId?: string; label: string; country: string; platform: string;
  type: "campaign" | "ad_set"; firstFullWeekMaturesAt?: string; weeks: Amount[]; daily: Record<string, Amount>;
};

export type VersyWeeklyMetaRoas = {
  asOf: string;
  daysOfFollowup: 8;
  trialDays: 7;
  weeks: Week[];
  rows: WeeklyRow[];
};

export function matureVersyWeeks(days: RoasDay[], asOf: number) {
  const available = new Set(matureVersyDays(days, asOf));
  return days.flatMap(({ date }) => {
    if (new Date(date).getUTCDay() !== 1) return [];
    const dates = Array.from({ length: 7 }, (_, index) => shiftDate(date, index));
    if (dates.some(day => !available.has(day))) return [];
    return [{ from: date, through: dates[6], dates }];
  }).slice(-2);
}

function matureVersyDays(days: RoasDay[], asOf: number) {
  return days.map(({ date }) => date).filter(date =>
    parisDatetimeToDate(`${shiftDate(date, 1)}T00:00`).getTime() + OBSERVATION_MS <= asOf);
}

function launchWeekMatures(launchDay: string) {
  const untilMonday = (8 - new Date(launchDay).getUTCDay()) % 7 || 7;
  const weekEnd = parisDatetimeToDate(`${shiftDate(launchDay, untilMonday)}T00:00`).getTime();
  return new Date(weekEnd + OBSERVATION_MS).toISOString();
}

export function versyDay8Attribution(rows: CampaignTransaction[], days: RoasDay[], asOf: number) {
  const selected = new Set(days.map(({ date }) => date));
  const output: Record<string, Record<string, number | null>> = {};
  const write = (date: string, id: string, cents: number | null) => {
    const daily = output[date] ??= {};
    const previous = daily[id];
    daily[id] = cents === null || previous === null ? null : (previous ?? 0) + cents;
  };

  for (const row of latestCampaignTransactions(rows, asOf)) {
    if (!selected.has(row.installDay) || !row.campaignId) continue;
    const refund = Boolean(Number(row.isRefund));
    const missingAmount = row.proceeds == null || row.proceeds === "" || !Number.isFinite(Number(row.proceeds));
    const freeTrial = !refund && row.name === "initial_purchase" && row.periodType?.toLowerCase() === "trial";
    if (freeTrial && (missingAmount || Number(row.proceeds) === 0)) continue;
    const installAt = Number(row.installTs);
    const occurred = Number(row.occurredAt);
    const validTime = row.installTs != null && row.occurredAt != null && Number.isFinite(installAt) && Number.isFinite(occurred);
    if (validTime && (occurred < installAt || occurred >= installAt + OBSERVATION_MS)) continue;
    const cents = validTime && !missingAmount ? Math.round(Number(row.proceeds) * 100) : null;
    const net = cents != null && refund ? -Math.abs(cents) : cents;
    write(row.installDay, row.campaignId, net);
    for (const adSet of VERSY_META_TRACKED_AD_SETS) {
      if (adSet.parentId !== row.campaignId || row.installDay < adSet.launchDay) continue;
      if (row.adSetId === adSet.id) write(row.installDay, adSet.id, net);
      else if (!row.adSetId && net !== 0) write(row.installDay, adSet.id, null);
    }
  }
  return output;
}

type CampaignSpend = { day: string; cid: string; spend: number };
type ReportInputs = {
  asOf: number;
  days: RoasDay[];
  campaigns: Campaign[];
  meta?: { totals: CampaignSpend[]; metaThrough: string; stale?: boolean } | null;
  adSetSpend?: AdSetDelivery | null;
  ledgers?: { day8: ReturnType<typeof versyDay8Attribution> }[];
  rates?: Record<string, number>;
};

export function buildVersyWeeklyMetaRoas({ asOf, days, campaigns, meta, adSetSpend, ledgers, rates }: ReportInputs): VersyWeeklyMetaRoas {
  const weeks = matureVersyWeeks(days, asOf);
  const matureDays = matureVersyDays(days, asOf);
  const spend = new Map((meta?.totals ?? []).map(row => [`${row.cid}:${row.day}`, row.spend]));
  const adValues = new Map((adSetSpend?.rows ?? []).map(row => [`${row.id}:${row.day}`, row.spend]));
  const campaignById = new Map(campaigns.map(campaign => [campaign.id, campaign]));
  const campaignRows = campaigns.map(campaign => ({ ...campaign, type: "campaign" as const }));
  const trackedAdSets = VERSY_META_TRACKED_AD_SETS.map(set => ({
    ...set, type: "ad_set" as const, platform: campaignById.get(set.parentId)?.platform ?? "ios",
  }));
  const rows = [...campaignRows, ...trackedAdSets].flatMap((record): WeeklyRow[] => {
    const adSet = record.type === "ad_set";
    const watch = !adSet && record.id === VERSY_META_FRANCE_V2_CAMPAIGN.id;
    const launchDay = adSet ? record.launchDay : watch ? VERSY_META_FRANCE_V2_CAMPAIGN.launchDay : undefined;
    const store = record.platform === "android" ? 1 : 0;
    const ledger = ledgers?.[store]?.day8;
    const observed = adSet ? adSetSpend : meta;
    const source = adSet ? adValues : spend;
    const amountsFor = (through: string, dates: string[]): Amount => {
      if (launchDay && through < launchDay) return { spendEur: null, proceedsEur: null, roas: null };
      const covered = observed && dates.every(day => day < observed.metaThrough || (day === observed.metaThrough && !observed.stale));
      const spendEur = covered ? dates.reduce((sum, day) => sum + (source.get(`${record.id}:${day}`) ?? 0), 0) : null;
      const amounts = dates.map(day => ({ cents: ledger?.[day]?.[record.id], rate: rates?.[day] }));
      const proceedsEur = ledger && amounts.every(amount => amount.cents !== null && (amount.rate ?? 0) > 0)
        ? amounts.reduce((sum, amount) => sum + (amount.cents ?? 0) / 100 / amount.rate!, 0) : null;
      return { spendEur, proceedsEur, roas: spendEur != null && spendEur > 0 && proceedsEur != null ? proceedsEur / spendEur : null };
    };
    const values = weeks.map(({ through, dates }) => amountsFor(through, dates));
    const daily = Object.fromEntries(matureDays.map(day => [day, amountsFor(day, [day])]));
    const hasMoney = values.some(value => (value.spendEur ?? 0) !== 0 || (value.proceedsEur ?? 0) !== 0);
    if (!hasMoney && !launchDay && !trackedAdSets.some(set => set.parentId === record.id)) return [];
    return [{ id: record.id, parentId: adSet ? record.parentId : undefined, label: record.label, country: record.country,
      platform: record.platform, type: record.type,
      firstFullWeekMaturesAt: launchDay ? launchWeekMatures(launchDay) : undefined, weeks: values, daily }];
  });
  return {
    asOf: new Date(asOf).toISOString(), daysOfFollowup: 8, trialDays: 7,
    weeks: weeks.map(({ from, through }) => ({ from, through, attributionGap: overlapsGap({ from, to: through }) })),
    rows,
  };
}
