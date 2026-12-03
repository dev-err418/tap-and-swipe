import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { campaignDays, organicDays, roasDays, roasRatio, totalRoas, VERSY_META_BRAZIL_CAMPAIGN, VERSY_META_MARKETS, VERSY_META_SPAIN_CAMPAIGN, type VersyRoasReport } from "../../lib/versy-meta-roas";
import { buildMatrix, multiple, type Report } from "../../lib/versy-acquisition-report";
import { VersyMetaRoasTables } from "../../components/analytics/VersyMetaRoasTables";
const now = new Date("2026-11-16T12:00:00Z"), days = roasDays(now), day = 86_400_000;

test("30 daily columns include today and keep the seventh-day conversion cohort immature", () => {
  assert.equal(days.length, 30);
  assert.equal(days[0].date, "2026-10-18");
  assert.equal(days.at(-1)?.date, "2026-11-16");
  assert.deepEqual(days.filter((d) => d.immature).map((d) => d.date), Array.from({ length: 8 }, (_, i) => `2026-11-${String(9 + i).padStart(2, "0")}`));
  assert.equal(roasRatio(20, 0), null);
  assert.equal(roasRatio(null, 20), null);
});

test("only selected campaigns contribute; blended ROAS is a ratio of summed money", () => {
  const campaigns = campaignDays({ data: [{ x: days[0].date, values: {
    "120255328753620450": { y: 20 },
    "120255385345590450": { y: 15 },
    "120255534469740450": { y: 25 },
    "other-app": { y: 999 },
  } }] }, { data: [{ x: days[0].date, values: {
    "120255328753620450": { y: 10 }, "120255385345590450": { y: 30 },
    "120255534469740450": { y: 10 },
  } }] }, days);
  assert.equal(campaigns["other-app"], undefined);
  const report: VersyRoasReport = { status: "ready", updatedAt: now.toISOString(), days, campaigns, organic: { FR: { [days[0].date]: { installs: 3, proceeds: 5 } } } };
  assert.equal(campaigns["120255534469740450"][days[0].date].roas, 2.5);
  assert.equal(totalRoas(report, VERSY_META_MARKETS[0], days[0].date), 1.3);
  report.organic.FR[days[0].date].proceeds = null;
  assert.equal(totalRoas(report, VERSY_META_MARKETS[0], days[0].date), null);
});

test("organic install cohorts exclude Meta and Apple Ads, and accrue later renewals and refunds", () => {
  const start = Date.parse("2026-11-01T10:00:00Z");
  const installs = ["organic", "meta", "apple"].map((appUserId) => ({ appUserId, installedAt: start, country: "FR", appVersion: "1.9.0" }));
  const attributes = new Map<string, Record<string, string>>([["meta", { acquisition_source: "meta" }], ["apple", { apple_search_ads_attribution: "true" }]]);
  const event = (transactionId: string, netProceeds: number, eventTs: number, isRefund = false) => ({ appUserId: "organic", originalTransactionId: "chain", transactionId,
    name: isRefund ? "cancellation" : "renewal", periodType: "normal", netProceeds, isRefund, isTrialConversion: false, eventTs, attributionTs: eventTs, expiresAt: 0 });
  const report = organicDays(installs, [event("paid", 20, start + 7 * day), event("weekly", 5, start + 14 * day), event("refund", -3, start + 14 * day, true)], attributes, days, now.getTime());
  assert.deepEqual(report.FR["2026-11-01"], { installs: 1, proceeds: 22 });
  assert.deepEqual(report.FR["2026-11-08"], { installs: 0, proceeds: 0 });
  assert.deepEqual(report.DE["2026-11-01"], { installs: 0, proceeds: 0 });
});

test("the Spain filter shows the Spanish Initial Conv campaign in both Meta ROAS tables", () => {
  const { id, name } = VERSY_META_SPAIN_CAMPAIGN;
  const date = days.at(-1)!.date;
  const values = campaignDays({ data: [{ x: date, values: { [id]: { y: 30 } } }] },
    { data: [{ x: date, values: { [id]: { y: 20 } } }] }, days);
  assert.equal(values[id][date].roas, 1.5);
  const report: Report = { days, delivery: { [id]: [date] }, tablesAvailable: true, trend: {}, organic: [],
    campaigns: [{ id, label: name, country: "ES", platform: "ios", values: values[id] },
      { id: "fr", label: "FR - Trials", country: "FR", platform: "ios", values: values[id] }] };
  const html = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report, country: "ES" }));
  assert.equal((html.match(/title="🇪🇸 - iOS - Initial Conv - Versy"/g) ?? []).length, 2);
  assert.doesNotMatch(html, /France · Blended ROAS/);
});

test("the single ROAS chart follows the country filter and all four Initial Conv campaigns appear in both tables", () => {
  const date = days.at(-1)!.date;
  const values = { [date]: { spend: 20, proceeds: 30, roas: 1.5 } };
  const campaigns = [
    VERSY_META_BRAZIL_CAMPAIGN,
    VERSY_META_SPAIN_CAMPAIGN,
    { id: "120255581722590450", name: "FR - iOS - Initial Conv - Versy" },
    { id: "120255534469740450", name: "FR - iOS - Initial Conv (30m) - Versy" },
  ].map(({ id, name }) => ({ id, label: name, country: name.slice(0, 2), platform: "ios", values }));
  const trend = [{ date, ...values[date], incomplete: false }];
  const report: Report = { days, campaigns, delivery: {}, organic: [], tablesAvailable: true, trend: { BR: trend, all: trend } };
  const all = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report }));
  assert.equal((all.match(/aria-label="[^"]*daily Meta spend in euros"/g) ?? []).length, 1);
  assert.doesNotMatch(all, />Brazil · Blended ROAS</);
  for (const name of ["🇧🇷 - iOS - Initial Conv - Versy", "🇪🇸 - iOS - Initial Conv - Versy", "🇫🇷 - iOS - Initial Conv - Versy", "🇫🇷 - iOS - Initial Conv (30m) - Versy"]) {
    assert.equal(all.split(`title="${name}"`).length - 1, 2, name);
  }
  const brazil = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report, country: "BR" }));
  assert.match(brazil, /aria-label="Blended ROAS and daily Meta spend in euros"/);
  assert.match(brazil, /title="🇧🇷 - iOS - Initial Conv - Versy"/);
  assert.doesNotMatch(brazil, /🇪🇸|🇫🇷/);
  const spain = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report, country: "ES" }));
  assert.match(spain, /Meta spend is unavailable/);
  assert.doesNotMatch(spain, /Brazil|🇧🇷/);
});

test("21-day tables group spend by country and calculate weekly returns from summed money", () => {
  const window = days.slice(-21);
  const values = Object.fromEntries(window.map(({ date }, i) => [date, { spend: i === 0 ? 50 : 10, proceeds: 20, roas: i === 0 ? 0.4 : 2 }]));
  const empty = Object.fromEntries(window.map(({ date }) => [date, { spend: 0, proceeds: 0, roas: null }]));
  const organic = Object.fromEntries(window.map(({ date }) => [date, { installs: 1, proceeds: 5 }]));
  const report: Report = { days: window, delivery: {}, tablesAvailable: true, trend: {}, organic: [{ FR: organic }], campaigns: [
    { id: "1", label: "FR - Android - Initial", country: "FR", platform: "android", values },
    { id: "2", label: "US - Retired", country: "US", platform: "ios", values: empty },
  ] };
  const weekly = buildMatrix(report, "all", true);
  assert.deepEqual(weekly.columns.map(c => c.pending), [false, false, true]);
  assert.deepEqual(weekly.groups.map(g => g.code), ["FR"]);
  assert.equal(multiple(weekly.total[0]), 175 / 110);
  const html = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report }));
  assert.equal((html.match(/<table /g) ?? []).length, 2);
  assert.equal((html.match(/title="Highest campaign ROAS for this week"/g) ?? []).length, 2);
  for (const name of ["Blended ROAS", "Daily Meta ROAS", "Weekly Meta ROAS", "Total blended ROAS", "🇫🇷", "Android", "Unfinished", "analytics-hatched"]) assert.ok(html.includes(name), name);
  assert.ok(!html.includes("refreshes automatically"));
  assert.ok(!html.includes("Retired"));
  assert.ok(html.indexOf("Total spend") < html.indexOf("France"));
  assert.ok(html.includes('aria-expanded="false"'));
  report.delivery["2"] = [window[0].date];
  assert.equal(buildMatrix(report, "all", true).total[0].spend, null);
  const failed = renderToStaticMarkup(createElement(VersyMetaRoasTables, { report: { ...report, tablesAvailable: false, campaigns: [] } }));
  assert.ok(failed.includes("could not be loaded"));
  assert.ok(!failed.includes("<table"));
});
