import { versionCohortConversions } from "./version-cohort-conversions";
import { parisDatetimeLocalValue, parisDatetimeToDate } from "./app-analytics-time";

export const VERSY_META_SPAIN_CAMPAIGN = { id: "120255574973160450", name: "ES - iOS - Initial Conv - Versy" } as const;
export const VERSY_META_BRAZIL_CAMPAIGN = { id: "120255660075190450", name: "BR - iOS - Initial Conv - Versy" } as const;
export const VERSY_META_FRANCE_V2_CAMPAIGN = { id: "120255802076040450", name: "FR - iOS - Initial Conv - Versy", launchDay: "2026-12-10" } as const;
const FRANCE_30M_CAMPAIGN_ID = "120255534469740450";
export const VERSY_META_TRACKED_AD_SETS = [
  { id: "120255534469950450", parentId: FRANCE_30M_CAMPAIGN_ID, label: "FR - iOS - Initial Conv (30m) - Versy (original)", country: "FR", launchDay: "2026-11-21" },
  { id: "120255597099470450", parentId: FRANCE_30M_CAMPAIGN_ID, label: "FR - iOS - Initial Conv (30m) - Versy - Widget", country: "FR", launchDay: "2026-11-26" },
  { id: "120255802076480450", parentId: VERSY_META_FRANCE_V2_CAMPAIGN.id, label: "FR - iOS - Initial Conv - Versy - v2", country: "FR", launchDay: VERSY_META_FRANCE_V2_CAMPAIGN.launchDay },
  { id: "120255802076740450", parentId: VERSY_META_SPAIN_CAMPAIGN.id, label: "ES - iOS - Initial Conv - Versy - v2", country: "ES", launchDay: VERSY_META_FRANCE_V2_CAMPAIGN.launchDay },
] as const;

export const VERSY_META_MARKETS = [
  { code: "FR", name: "France", flag: "🇫🇷", campaigns: [
    { id: "120255328753620450", name: "FR - Trials - Versy" },
    { id: "120255385345590450", name: "FR - Qualified Trials (2h) - Versy" },
    { id: FRANCE_30M_CAMPAIGN_ID, name: "FR - iOS - Initial Conv (30m) - Versy" },
    VERSY_META_FRANCE_V2_CAMPAIGN,
  ] },
  { code: "DE", name: "Germany", flag: "🇩🇪", campaigns: [
    { id: "120255328782510450", name: "DE - Trials - Versy - Copy" },
  ] },
  { code: "ES", name: "Spain", flag: "🇪🇸", campaigns: [VERSY_META_SPAIN_CAMPAIGN] },
  { code: "BR", name: "Brazil", flag: "🇧🇷", campaigns: [VERSY_META_BRAZIL_CAMPAIGN] },
] as const;
export type RoasMarket = { code: string; campaigns: readonly { id: string }[] };
const DAY = 86_400_000;
export type RoasDay = { date: string; immature: boolean };
export type OrganicMetric = { installs: number; proceeds: number | null };
type OrganicByMarket = Record<string, Record<string, OrganicMetric>>;

export function roasDays(now = new Date()): RoasDay[] {
  const today = Date.parse(parisDatetimeLocalValue(now).slice(0, 10));
  return Array.from({ length: 30 }, (_, i) => ({ date: new Date(today - (29 - i) * DAY).toISOString().slice(0, 10), immature: 29 - i <= 7 }));
}
type Install = Parameters<typeof versionCohortConversions>[0][number] & { country: string };
type Event = Parameters<typeof versionCohortConversions>[1][number];
/** Reuse the dashboard's transaction ownership, refund, renewal and missing-money rules. */
export function organicDays(installs: Install[], events: Event[], attributes: Map<string, Record<string, string>>, days: RoasDay[], asOf: number, markets: readonly RoasMarket[] = VERSY_META_MARKETS): OrganicByMarket {
  const organic: OrganicByMarket = {};
  for (const market of markets) {
    organic[market.code] = {};
    const countryInstalls = installs.filter((install) => install.country === market.code);
    for (const { date } of days) {
      const start = parisDatetimeToDate(`${date}T00:00`).getTime();
      const next = new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
      const end = parisDatetimeToDate(`${next}T00:00`).getTime();
      const metrics = [...versionCohortConversions(countryInstalls, events, attributes, start, end, asOf).values()].map((row) => row.nonAds);
      organic[market.code][date] = {
        installs: metrics.reduce((sum, metric) => sum + metric.installs, 0),
        proceeds: metrics.some((metric) => metric.missingProceeds) ? null : metrics.reduce((sum, metric) => sum + metric.proceeds, 0),
      };
    }
  }
  return organic;
}
