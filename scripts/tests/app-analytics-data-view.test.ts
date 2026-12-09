import assert from "node:assert/strict";
import test from "node:test";
import { compactAppDataView } from "../../lib/app-analytics-data-view";
import { buildAnalyticsMarkets } from "../../lib/analytics-markets";
import type { MobileAppAnalytics } from "../../lib/mobile-app-analytics";
import { ASSIGNED_KEY, buildUserJourney, userJourneyDefinition } from "../../lib/user-journey";

const start = Date.parse("2026-10-01T00:00:00Z"), day = 86400000;
test("compact app data preserves every selectable market and strict ROAS without mutating snapshots", () => {
  const markets = buildAnalyticsMarkets({ period: "month", startMs: start, endMs: start + 30 * day, asOf: start + 40 * day,
    installs: Array.from({ length: 30 }, (_, i) => ({ appUserId: String(i), installedAt: start, appVersion: "1.0",
      language: ["en", "es", "pt", "de", "fr"][i % 5], country: ["US", "GB", "BR", "DE", "FR", "ES"][i % 6] })),
    events: [], attributes: new Map(), downloads: [] });
  const matched = { key: "matched", realizedRoas: 2, realizedRoasBasis: { startMs: start, endMs: start + day, users: 1, matureUsers: 1, proceeds: 4, spendUsd: 2, missingMoney: false } };
  const report = { id: "glow", markets, countryComparisons: { options: [{ code: "US" }, { code: "GB" }], slices: {} },
    snapshotUpdatedAt: "2026-11-01T00:00:00Z", appleAdsKeywords: { rows: [matched, { key: "legacy", realizedRoas: 999 }], countries: { US: [matched] } },
  } as unknown as MobileAppAnalytics;
  const compact = compactAppDataView(report);
  assert.deepEqual(Object.keys(compact.markets!.slices).sort(), ["all:GB", "all:US", "all:all"]);
  for (const key of Object.keys(compact.markets!.slices)) assert.deepEqual(compact.markets!.slices[key], markets.slices[key]);
  assert.equal(compact.snapshotUpdatedAt, report.snapshotUpdatedAt);
  assert.equal(compact.appleAdsKeywords!.rows[0].realizedRoas, 2);
  assert.equal(compact.appleAdsKeywords!.countries.US[0].realizedRoas, 2);
  assert.equal(compact.appleAdsKeywords!.rows[1].realizedRoas, null);
  assert.equal(report.appleAdsKeywords!.rows[1].realizedRoas, 999);
  assert.ok(JSON.stringify(compact).length < JSON.stringify(report).length / 4);
});

test("cached Versy iOS views include Verso and historical Learn in the country journey table", () => {
  const definition = userJourneyDefinition("versy")!;
  const journey = buildUserJourney({
    ...definition, variants: definition.variants.filter(({ key }) => key !== "bible_widget_learn" && key !== "verso"),
  }, [{ variant: "bible_widget", key: ASSIGNED_KEY, users: 12 }]);
  const report = {
    id: "versy", userJourney: journey,
    experiments: [{ id: "versy_onboarding_widget_learn_fr_v1" }],
    countryComparisons: { options: [{ code: "FR" }, { code: "ES" }],
      slices: { FR: { userJourney: journey }, ES: { userJourney: journey } } },
  } as unknown as MobileAppAnalytics;
  const compact = compactAppDataView(report, true);
  for (const updated of [
    compact.userJourney, compact.countryComparisons?.slices.FR.userJourney, compact.countryComparisons?.slices.ES.userJourney,
  ]) {
    assert.equal(updated?.variants.find(({ key }) => key === "verso")?.assigned, 0);
    const widgetRows = updated?.variants.filter(({ family }) => family === "Bible Widget");
    assert.deepEqual(widgetRows?.map(({ key, assigned }) => [key, assigned]), [
      ["bible_widget", 12], ["bible_widget_shorter", 0], ["bible_widget_learn", 0],
    ]);
  }
  assert.deepEqual(compact.experiments, []);
  assert.equal(report.experiments.length, 1);
  assert.ok(journey.variants.every(({ key }) => key !== "bible_widget_learn"));
});
