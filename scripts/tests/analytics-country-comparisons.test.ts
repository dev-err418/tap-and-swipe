import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AppOverviewPanel from "../../components/analytics/AppOverviewPanel";
import { analyticsCountryOptions, monthlyCountryProceeds } from "../../lib/analytics-country-options";
import { buildAppCountryComparisons } from "../../lib/app-country-comparisons";
import { experimentMinimumInstallVersion } from "../../lib/app-experiment-cohort";
import { GLOW_PAYWALL_FLOW_ALLOCATION, GLOW_PAYWALL_FLOW_ID, GLOW_PAYWALL_FLOW_KEY } from "../../lib/glow-onboarding-experience";
import { VERSY_YEARLY_PRICE_EXPERIMENT, VERSY_YEARLY_PRICES } from "../../lib/versy-yearly-price-cohorts";
import { ASSIGNED_KEY, buildUserJourney, userJourneyDefinition } from "../../lib/user-journey";
import { loadUserJourney } from "../../lib/user-journey-queries";

const day = 86_400_000, start = Date.parse("2026-10-01T00:00:00Z"), asOf = start + 20 * day;
const install = (appUserId: string, country: string, appVersion = "1.8.3", installedAt = start) => ({ appUserId, country, appVersion, installedAt });
type Event = Parameters<typeof buildAppCountryComparisons>[0]["events"][number];
const event = (appUserId: string, extra: Partial<Event> = {}): Event => ({ appUserId, originalTransactionId: appUserId,
  transactionId: appUserId, name: "initial_purchase", periodType: "normal", netProceeds: 30, isRefund: false,
  isTrialConversion: false, eventTs: start + day, attributionTs: start + day, expiresAt: 0, ...extra });

test("top three countries rank period proceeds, excluding unknown countries with stable tie ordering", () => {
  assert.deepEqual(analyticsCountryOptions("glow", [
    { country: "US", proceeds: 100 }, { country: "us", proceeds: -90 },
    { country: "MX", proceeds: 50 }, { country: "CA", proceeds: 30 }, { country: "GB", proceeds: 30 },
    { country: "unknown", proceeds: 500 }, { country: "FR", proceeds: Number.NaN },
  ]), [{ code: "MX", proceeds: 50 }, { code: "CA", proceeds: 30 }, { code: "GB", proceeds: 30 }]);
  assert.deepEqual(analyticsCountryOptions("poky", []), []);
});

test("Versy keeps the ranked markets and provides Spain and Brazil shortcuts", () => {
  const rows = [
    { country: "FR", proceeds: 300 }, { country: "US", proceeds: 200 },
    { country: "DE", proceeds: 100 }, { country: "es", proceeds: 20 },
  ];
  assert.deepEqual(analyticsCountryOptions("versy", rows), [
    { code: "FR", proceeds: 300 }, { code: "ES", proceeds: 20 }, { code: "DE", proceeds: 100 }, { code: "BR", proceeds: 0 },
  ]);
  assert.deepEqual(analyticsCountryOptions("versy", [...rows, { country: "BR", proceeds: 400 }]).map(({ code }) => code), ["BR", "FR", "ES"]);
});

for (const appId of ["glow", "poky", "versy"] as const) {
  test(`${appId} country comparisons preserve nonpayers and anonymous subscription outcomes without cross-country leakage`, () => {
    const firstCountry = appId === "versy" ? "ES" : "US";
    const secondCountry = appId === "versy" ? "FR" : "MX";
    const definition = userJourneyDefinition(appId)!;
    const variant = definition.variants[0].key;
    const attrs = {
      ...definition.cohortAttributes, [definition.variantAttribute]: variant,
      [GLOW_PAYWALL_FLOW_KEY]: JSON.stringify({ schema: 1, experiment: GLOW_PAYWALL_FLOW_ID, allocation: GLOW_PAYWALL_FLOW_ALLOCATION,
        environment: "production", randomized: true, language: "en", variant: "standard", assignedAt: start, updatedAt: start }),
      gp1_a_native_yearly_prices_v4: JSON.stringify({ schema: 1, experiment: "native_yearly_prices_v4", experimentName: "Yearly prices",
        variant: "yr_34", variantName: "yr_34", paywall: "yr_34", language: "en", expectedProduct: "yearly", assignedAt: start,
        randomized: true, variantCount: 3, environment: "production" }),
      onboarding_offer_experiment: "poky_onboarding_trial_v3", onboarding_offer_variant: "current", onboarding_offer_allocation: "25_25_25_25",
      onboarding_offer_assigned_at: String(start), yearly_price_experiment_id: VERSY_YEARLY_PRICE_EXPERIMENT,
      yearly_price_allocation: "50_50", yearly_price_product_id: VERSY_YEARLY_PRICES[0].productID, yearly_price_assigned_at: String(start),
    };
    const journey = (assigned: number) => buildUserJourney(definition, [
      { variant, key: ASSIGNED_KEY, users: assigned }, { variant, key: definition.variants[0].steps[0].attribute, users: assigned },
    ]);
    const report = buildAppCountryComparisons({ appId, asOf,
      countries: [{ country: firstCountry, proceeds: 10 }, { country: secondCountry, proceeds: 30 },
        ...(appId === "versy" ? [{ country: "MX", proceeds: 100 }] : [])],
      installs: [install("payer", firstCountry, definition.minimumInstallVersion ?? experimentMinimumInstallVersion(appId)),
        install("free", firstCountry, definition.minimumInstallVersion ?? experimentMinimumInstallVersion(appId)),
        install("second-payer", secondCountry, definition.minimumInstallVersion ?? experimentMinimumInstallVersion(appId)),
        install("old", "FR", "1.0.0"), install("old", firstCountry, experimentMinimumInstallVersion(appId), start + day)],
      events: [event("payer", { periodType: "trial", netProceeds: 0, expiresAt: start + 8 * day }),
        event("", { originalTransactionId: "payer", transactionId: "paid", name: "renewal", netProceeds: 12, eventTs: start + 8 * day }),
        event("", { originalTransactionId: "payer", transactionId: "paid", name: "cancellation", isRefund: true, netProceeds: -2, eventTs: start + 9 * day }),
        event("second-payer")],
      attributes: new Map(["payer", "free", "second-payer", "old"].map((id) => [id, attrs])),
      journey: journey(3), journeyCountries: { [firstCountry]: journey(2), [secondCountry]: journey(1) },
    });
    assert.deepEqual(report.options, appId === "versy"
      ? [{ code: "MX", proceeds: 100 }, { code: "FR", proceeds: 30 }, { code: "ES", proceeds: 10 }, { code: "BR", proceeds: 0 }]
      : [{ code: "MX", proceeds: 30 }, { code: "US", proceeds: 10 }]);
    for (const [code, installs, proceeds] of [[firstCountry, 2, 10], [secondCountry, 1, 30]] as const) {
      const slice = report.slices[code];
      assert.equal(slice.userJourney!.variants[0].assigned, installs);
      assert.equal(slice.userJourney!.variants[0].steps[0].users, installs);
      assert.equal(slice.userJourney!.variants[0].conversions!.global.proceeds, proceeds);
      const comparison = slice.paywallCohortComparisons?.flows ?? slice.yearlyPriceComparison ?? slice.paywallFlowComparison!;
      const metric = comparison.rows[0].conversions!.global;
      assert.equal(metric.installs, installs);
      assert.equal(metric.proceeds, proceeds);
      assert.equal(metric.refunds, code === firstCountry ? 1 : 0);
      if (appId === "glow") {
        assert.equal(slice.paywallCohortComparisons!.prices.rows[0].conversions!.global.proceeds, proceeds);
        assert.equal(slice.paywallCohortComparisons!.flowPrices.rows[0].conversions!.global.proceeds, proceeds);
      }
      if (appId !== "poky") assert.equal(slice.trialCancelTiming!.trials, code === firstCountry ? 1 : 0);
    }
    assert.doesNotMatch(JSON.stringify(report), /appUserId|originalTransactionId|transactionId/);
    const html = renderToStaticMarkup(createElement(AppOverviewPanel, { appId, installs: 3, windowLabel: "Last 7 days",
      trend: [], countries: [], plans: [], retention: [], countryComparisons: report }));
    assert.match(html, /role="group" aria-label="Country"/);
    assert.match(html, /aria-pressed="true"[^>]*><span[^>]*>🌍<\/span>All countries/);
    if (appId === "versy") {
      assert.match(html, /All countries[\s\S]*Mexico[\s\S]*France[\s\S]*Spain[\s\S]*Brazil/);
      assert.doesNotMatch(html, /United States|🇩🇪/);
    } else {
      assert.match(html, /Mexico[\s\S]*United States/);
    }
  });
}

test("Poky pools matching flows from different releases within each country", () => {
  const assignment = (experiment: string, allocation: string) => ({ poky_tracking_environment: "production",
    onboarding_offer_experiment: experiment, onboarding_offer_allocation: allocation,
    onboarding_offer_variant: "trial", onboarding_offer_assigned_at: String(start) });
  const report = buildAppCountryComparisons({ appId: "poky", asOf, journey: null,
    countries: [{ country: "US", proceeds: 30 }, { country: "FR", proceeds: 100 }],
    installs: [install("v1", "US", "1.1.5"), install("v2", "US", "1.1.10"), install("v3", "FR", "1.1.12")],
    attributes: new Map([
      ["v1", assignment("poky_onboarding_trial_v1", "50_50")],
      ["v2", assignment("poky_onboarding_trial_v2", "25_25_50")],
      ["v3", assignment("poky_onboarding_trial_v3", "25_25_25_25")],
    ]), events: [event("v1"), event("v3", { netProceeds: 100 })],
  });
  const us = report.slices.US.paywallFlowComparison!.rows[1].conversions!.global;
  assert.equal(us.installs, 2);
  assert.equal(us.proceeds, 30);
  assert.equal(report.slices.FR.paywallFlowComparison!.rows[1].installs, 1);
  assert.equal(report.slices.FR.paywallFlowComparison!.rows[1].conversions!.global.proceeds, 100);
});

test("journey country totals and first-version groups sum back to All countries", async () => {
  let sql = "";
  const rows = [
    { variant: "iam", version: "1.8.8", country: "US", key: ASSIGNED_KEY, users: 2 },
    { variant: "iam", version: "1.8.9", country: "US", key: ASSIGNED_KEY, users: 1 },
    { variant: "iam", version: "1.8.8", country: "MX", key: ASSIGNED_KEY, users: 4 },
    { variant: "iam", version: "1.8.8", country: "unknown", key: ASSIGNED_KEY, users: 1 },
  ];
  const report = await loadUserJourney(async <T,>(query: string): Promise<T[]> => { sql = query; return rows as T[]; },
    "glow", 54736, "1970-01-01 00:00:00", "2026-10-22 00:00:00", "1.8.3", true);
  assert.equal(report.variants[0].assigned, 8);
  assert.equal(report.countries!.US.variants[0].assigned, 3);
  assert.equal(report.countries!.MX.variants[0].assigned, 4);
  assert.equal(report.versions!.find((row) => row.version === "1.8.8")!.tracked, 7);
  assert.match(sql, /argMin\(upper\(ifNull\(nullIf\(JSONExtractString\(headers, 'Cf-Ipcountry'/);
  assert.match(sql, /GROUP BY variant, step, version, country/);
});

for (const appId of ["glow", "poky", "versy"] as const) {
  test(`${appId} picker ranks the last 30 days of net proceeds, including renewals and refunds`, () => {
    const now = 100 * day;
    const money = (country: string, proceeds: number | null, daysAgo: number, name = "initial_purchase") =>
      ({ country, netProceeds: proceeds, eventTs: now - daysAgo * day, name });
    const rows = monthlyCountryProceeds([
      money("US", 900, 31), // Older revenue must not win.
      money("JP", 80, 30), // Inclusive start of the monthly window.
      money("CA", 70, 20, "renewal"),
      money("GB", 60, 2), money("gb", -10, 1, "cancellation"),
      money("FR", 100, 3), money("FR", -90, 1, "cancellation"),
      money("DE", 999, 1, "cancellation"), // Ordinary cancellation isn't revenue.
      money("unknown", 999, 2), money("US", 999, 0), // Unknown/future excluded.
      money("US", null, 1), money("US", Number.NaN, 1),
    ], now);
    assert.deepEqual(analyticsCountryOptions(appId, rows), [
      { code: "JP", proceeds: 80 }, { code: "CA", proceeds: 70 },
      ...(appId === "versy" ? [{ code: "ES", proceeds: 0 }, { code: "BR", proceeds: 0 }] : [{ code: "GB", proceeds: 50 }]),
    ]);
  });
}
