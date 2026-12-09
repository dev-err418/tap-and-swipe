import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildVersyPaywallComparison, VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE, VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE } from "../../lib/versy-paywall-comparison";
import { buildAppCountryComparisons } from "../../lib/app-country-comparisons";
import VersyPaywallComparisonPanel from "../../components/analytics/VersyPaywallComparisonPanel";
import { VERSY_YEARLY_PRICES } from "../../lib/versy-yearly-price-cohorts";
import { VERSY_HARD_PAYWALL_EXPERIMENT, VERSY_FIXED_YEARLY_PRICE } from "../../lib/versy-paywall-policy";
import { VERSY_META_ONBOARDING_EXPERIMENT, VERSY_VERSO_EXPERIMENT, VERSY_WIDGET_LEARN_EXPERIMENT, VERSY_WIDGET_ONBOARDING_EXPERIMENT, VERSY_WIDGET_SCROLL_ONBOARDING_EXPERIMENT } from "../../lib/versy-onboarding-routes";

const hour = 3_600_000, start = Date.parse("2026-10-20T00:00:00Z"), asOf = start + 72 * hour;
const install = (appUserId: string, extra = {}) => ({ appUserId, country: "US", appVersion: "1.2.6", installedAt: start, ...extra });
const assignment = (extra = {}) => ({ country: "US", versy_tracking_environment: "production",
  onboarding_experiment_id: "scroll_the_bible_v1", onboarding_variant: "bible_widget",
  onboarding_paywall_experiment_id: "versy_yearly_paywalls_v1", onboarding_paywall_access_variant: "hard",
  yearly_price_experiment_id: "versy_yearly_price_v3", yearly_price_allocation: "50_50",
  yearly_price_product_id: VERSY_YEARLY_PRICES[0].productID, yearly_price_assigned_at: String(start), ...extra });
type Event = Parameters<typeof buildAppCountryComparisons>[0]["events"][number];
const event = (appUserId: string, extra: Partial<Event> = {}): Event => ({ appUserId, originalTransactionId: appUserId,
  transactionId: appUserId, name: "initial_purchase", periodType: "trial", netProceeds: 0, isRefund: false, isTrialConversion: false,
  eventTs: start + hour, attributionTs: start + hour, expiresAt: start + 170 * hour, ...extra });
const enrollment = (extra = {}) => JSON.stringify({ schema: 1, environment: "production",
  experiment: "versy_onboarding_outcomes_v1", experimentName: "Onboarding outcomes",
  variant: "bible_widget", variantName: "Bible Widget", paywall: "bible_widget", language: "en",
  assignedAt: start, randomized: false, variantCount: 3, expectedProduct: VERSY_YEARLY_PRICES[0].productID, ...extra });

test("onboarding D8 only joins the matching test and verified Welcome timestamp", () => {
  const attributes = new Map([
    ["verso", assignment({ onboarding_experiment_id: VERSY_VERSO_EXPERIMENT,
      [VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ experiment: "versy_onboarding_outcomes_v3", assignedAt: start + hour }) })],
    ["learn", assignment({ onboarding_experiment_id: VERSY_WIDGET_LEARN_EXPERIMENT, [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment() })],
    ["unverified", assignment({ onboarding_experiment_id: VERSY_VERSO_EXPERIMENT })],
    ["forced", assignment({ onboarding_experiment_id: VERSY_META_ONBOARDING_EXPERIMENT, [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment() })],
  ]);
  const report = buildVersyPaywallComparison([...attributes.keys()].map((id) => install(id)), [
    event("verso", { periodType: "normal", netProceeds: 18, eventTs: start + 2 * hour }),
    event("learn", { periodType: "normal", netProceeds: 55 }),
    event("unverified", { periodType: "normal", netProceeds: 100 }),
  ], attributes, start + 9 * 24 * hour);
  const metric = (id: string) => report.onboardingExperiments?.find((test) => test.id === id)
    ?.rows.find((row) => row.version === "bible_widget")?.conversions?.global;
  assert.deepEqual(metric(VERSY_VERSO_EXPERIMENT)?.day8, { users: 1, proceeds: 18 });
  assert.deepEqual(metric(VERSY_WIDGET_LEARN_EXPERIMENT)?.day8, { users: 1, proceeds: 55 });
});

test("current iOS route assignments without a note record remain in the paywall flow cohort", () => {
  const attrs = new Map([
    ["current", assignment({ onboarding_experiment_id: VERSY_WIDGET_ONBOARDING_EXPERIMENT })],
    ["legacy", assignment({ onboarding_experiment_id: VERSY_WIDGET_SCROLL_ONBOARDING_EXPERIMENT })],
    ["migrated", assignment({ onboarding_experiment_id: "versy_onboarding_widget_migrated_scroll_v1" })],
  ]);
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id, { appVersion: "1.3.8" })),
    [event("current", { periodType: "normal", netProceeds: 20 }), event("migrated", { periodType: "normal", netProceeds: 50 })], attrs, asOf);
  assert.equal(report.rows.find((row) => row.version === "hard")?.installs, 2);
  assert.equal(report.rows.find((row) => row.version === "hard")?.conversions?.global.proceeds, 20);
  assert.ok(report.noteExperiment!.day8!.fiftyFifty.every((row) => row.enrolled === 0));
  assert.ok(report.noteExperiment?.overall.rows.every((row) => row.installs === 0));
});

test("fixed hard rollout includes both Widgets, preserves original outcomes and leaves Scroll dismissible", () => {
  const fixed = {
    onboarding_paywall_experiment_id: VERSY_HARD_PAYWALL_EXPERIMENT,
    yearly_price_experiment_id: VERSY_FIXED_YEARLY_PRICE.experiment,
    yearly_price_allocation: VERSY_FIXED_YEARLY_PRICE.allocation,
    yearly_price_product_id: VERSY_FIXED_YEARLY_PRICE.productID,
    yearly_price_assigned_at: String(start + 48 * hour),
  };
  const attrs = new Map([
    ...["bible_widget", "bible_widget_shorter", "scroll_the_bible"].map((flow) => [flow, assignment({ ...fixed,
      onboarding_variant: flow, [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ variant: flow, paywall: flow }),
    })] as const),
    ["old-soft", assignment({ onboarding_paywall_access_variant: "dismissible" })],
    ["invalid-soft", assignment({ ...fixed, onboarding_paywall_access_variant: "dismissible" })],
  ]);
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id)), [
    event("bible_widget", { periodType: "normal", netProceeds: 15 }), event("scroll_the_bible"),
  ], attrs, asOf);
  assert.deepEqual(report.rows.map((r) => r.installs), [2, 1, 1, 0, 0]);
  assert.equal(report.rows[0].conversions!.global.proceeds, 15);
  assert.equal(report.checkpoints.hard[0].paid, 1);
  assert.ok(report.noteExperiment!.day8!.fiftyFifty.every((row) => row.enrolled === 0));
});

test("original enrollment retains both trial lengths, direct purchases and non-payers across price migrations", () => {
  const later = start + 10 * 24 * hour;
  const attrs = new Map([
    ["seven", assignment({ yearly_price_assigned_at: String(start + 9 * 24 * hour),
      [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment() })],
    ["nonpayer", assignment({ [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment() })],
    ...["three", "three-nonpayer"].map((id) => [id, assignment({
      [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ expectedProduct: `${VERSY_YEARLY_PRICES[0].productID}.trial3` }),
    })] as const),
  ]);
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id)), [
    event("seven"),
    event("seven", { originalTransactionId: "seven-weekly", transactionId: "weekly", periodType: "normal",
      netProceeds: 5, eventTs: start + 2 * hour }),
    event("", { originalTransactionId: "seven", transactionId: "renewal", name: "renewal", periodType: "normal",
      netProceeds: 30, eventTs: start + 8 * 24 * hour }),
    event("", { originalTransactionId: "seven", transactionId: "renewal", name: "cancellation", periodType: "normal",
      isRefund: true, netProceeds: -5, eventTs: start + 9 * 24 * hour }),
    event("three", { expiresAt: start + 73 * hour }),
    event("", { originalTransactionId: "three", transactionId: "three-renewal", name: "renewal", periodType: "normal",
      netProceeds: 40, eventTs: start + 74 * hour }),
  ], attrs, later);
  const metric = report.rows[0].conversions!.global;
  assert.deepEqual([metric.installs, metric.trials, metric.finishedTrials, metric.paid, metric.installPaid, metric.proceeds, metric.refunds],
    [4, 2, 2, 2, 2, 70, 1]);
  assert.equal(metric.proceeds / metric.installs, 17.5);
  assert.equal(report.checkpoints.hard[0].trials, 2);
  assert.equal(report.warnings.length, 0);
});

test("mixed trial lengths use their actual expiry and include Mexico and unknown-country revenue", () => {
  const observedAt = start + 96 * hour;
  const attrs = new Map([
    ["three", assignment({ country: "MX", yearly_price_experiment_id: "versy_yearly_price_v4",
      yearly_price_allocation: "25_25_25_25", yearly_price_product_id: `${VERSY_YEARLY_PRICES[0].productID}.trial3` })],
    ["seven", assignment({ country: "" })],
    ["conflicting", assignment({ country: "FR" })],
  ]);
  const report = buildVersyPaywallComparison([
    install("three", { country: "MX" }), install("seven", { country: "unknown" }), install("conflicting"),
  ], [
    event("three", { expiresAt: start + 73 * hour }),
    event("", { originalTransactionId: "three", transactionId: "renewal", name: "renewal", periodType: "normal",
      netProceeds: 30, eventTs: start + 74 * hour }),
    event("seven"),
    event("conflicting", { periodType: "normal", netProceeds: 10 }),
  ], attrs, observedAt);
  const metric = report.rows[0].conversions!.global;
  assert.deepEqual([metric.installs, metric.trials, metric.finishedTrials, metric.paid, metric.installPaid, metric.proceeds],
    [3, 2, 1, 1, 2, 40]);
  assert.equal(metric.missingProceeds, false);
});

test("present but invalid original enrollment cannot fall back to mutable price attributes", () => {
  const attrs = new Map([
    ["corrupt", assignment({ [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: "{" })],
    ["sandbox", assignment({ [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ environment: "sandbox" }) })],
    ["wrong-flow", assignment({ [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ variant: "scroll_the_bible", paywall: "scroll_the_bible" }) })],
    ["future", assignment({ [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ assignedAt: asOf + hour }) })],
    ["legacy", assignment()],
  ]);
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id)), [], attrs, asOf);
  assert.equal(report.rows[0].installs, 1);
  assert.equal(report.warnings.length, 2);
});

test("country comparisons include verified ad-routed installs in their saved flow without inferring note enrollment", () => {
  const saved = (flow: string) => assignment({ onboarding_experiment_id: VERSY_META_ONBOARDING_EXPERIMENT,
    onboarding_variant: flow, yearly_price_assigned_at: String(start + 2 * hour),
    [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ variant: flow, paywall: flow }),
  });
  const attributes = new Map([
    ["french", saved("scroll_the_bible")], ["german", saved("bible_widget_shorter")],
    ["missing", assignment({ onboarding_experiment_id: VERSY_META_ONBOARDING_EXPERIMENT })],
  ]);
  const report = buildAppCountryComparisons({ appId: "versy", asOf, journey: null,
    countries: [{ country: "FR", proceeds: 0 }, { country: "DE", proceeds: 0 }], attributes,
    installs: [install("french", { country: "FR" }), install("german", { country: "DE" }), install("missing", { country: "FR" })],
    events: [event("french"), event("german"), event("missing")],
  });
  const france = report.slices.FR.versyPaywallComparison!;
  const germany = report.slices.DE.versyPaywallComparison!;
  assert.deepEqual(france.rows.map((row) => [row.installs, row.conversions!.global.trials]), [[0, 0], [0, 0], [1, 1], [0, 0], [0, 0]]);
  assert.equal(germany.rows[0].conversions!.global.trials, 1);
  assert.match(france.warnings[0], /1 invalid original onboarding records/);
  assert.ok(france.noteExperiment!.day8!.fiftyFifty.every((row) => row.enrolled === 0));
  assert.ok(germany.noteExperiment!.day8!.fiftyFifty.every((row) => row.enrolled === 0));
});

test("all countries and trial offers enter; widget flows pool and Scroll ignores its access draw", () => {
  const attrs = new Map([
    ["full", assignment()], ["short", assignment({ onboarding_variant: "bible_widget_shorter" })],
    ["soft", assignment({ onboarding_paywall_access_variant: "dismissible" })],
    ["scroll", assignment({ onboarding_variant: "scroll_the_bible" })],
    ["retired7", assignment({ yearly_price_experiment_id: "versy_yearly_price_v4", yearly_price_allocation: "25_25_25_25" })],
    ["retired3", assignment({ yearly_price_experiment_id: "versy_yearly_price_v4", yearly_price_allocation: "25_25_25_25", yearly_price_product_id: `${VERSY_YEARLY_PRICES[0].productID}.trial3` })],
    ["migrated", assignment({ yearly_price_allocation: "migrated" })],
    ["old", assignment()], ["dev", assignment({ versy_tracking_environment: "development" })],
    ["mx", assignment({ country: "MX" })], ["conflict", assignment({ country: "FR" })],
    ["unknown", assignment({ country: "" })], ["bad-time", assignment({ yearly_price_assigned_at: "" })],
    ["future", assignment({ yearly_price_assigned_at: String(asOf + hour) })],
    ["old-access", assignment({ onboarding_paywall_experiment_id: "retired" })],
  ]);
  const report = buildVersyPaywallComparison([
    install("old", { appVersion: "1.2.5", installedAt: start - hour }),
    ...[...attrs.keys()].map((id) => install(id)), install("full"),
  ], [], attrs, asOf);
  assert.deepEqual(report.rows.map((row) => row.installs), [8, 1, 1, 0, 0]);
  assert.deepEqual(report.checkpoints.hard.map((point) => point.installs), [8, 8]);
  assert.equal(report.warnings.length, 1);
  assert.doesNotMatch(JSON.stringify(report), /appUserId|originalTransactionId|transactionId/);
});

test("24h and 48h outcomes freeze cancellations and payments at each user's enrollment checkpoint", () => {
  const attrs = new Map(["cancel-later", "cancel-early", "keep", "paid", "both", "free", "recent", "late-assignment"]
    .map((id) => [id, assignment(id === "late-assignment" ? { yearly_price_assigned_at: String(start + 30 * hour) } : {})]));
  const installs = [...attrs.keys()].map((id) => install(id, id === "recent" ? { installedAt: start + 40 * hour } : {}));
  const report = buildVersyPaywallComparison(installs, [
    event("cancel-later"), event("", { originalTransactionId: "cancel-later", name: "cancellation", eventTs: start + 30 * hour }),
    event("cancel-early"), event("alias", { originalTransactionId: "cancel-early", name: "cancellation", eventTs: start + 20 * hour }),
    event("keep"), event("", { originalTransactionId: "keep", name: "cancellation", eventTs: start + 80 * hour }),
    event("paid", { periodType: "normal", netProceeds: 20 }),
    event("both"), event("both", { originalTransactionId: "both-paid", periodType: "normal", netProceeds: 10, eventTs: start + 25 * hour }),
    event("recent", { eventTs: start + 41 * hour }),
    event("late-assignment"), // Before assignment, with a later renewal: neither belongs to this cohort.
    event("", { originalTransactionId: "late-assignment", name: "renewal", periodType: "normal", netProceeds: 30, eventTs: start + 35 * hour }),
  ], attrs, asOf);
  const [at24, at48] = report.checkpoints.hard;
  assert.deepEqual([at24.installs, at24.trials, at24.uncancelledTrials, at24.paid, at24.uncancelledOrPaid], [8, 5, 4, 1, 5]);
  assert.deepEqual([at48.installs, at48.trials, at48.uncancelledTrials, at48.paid, at48.uncancelledOrPaid], [6, 4, 2, 2, 3]);
  assert.equal(report.rows[0].conversions!.global.proceeds, 30);
  assert.equal(report.rows[0].conversions!.global.finishedTrials, 0);
});

test("expiry and missing data are explicit, and no immature user is counted as a failure", () => {
  const attrs = new Map(["expired", "missing", "paid-unknown", "recent"].map((id) => [id, assignment()]));
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id, id === "recent" ? { installedAt: asOf - hour } : {})), [
    event("expired", { expiresAt: start + 40 * hour }), event("missing", { expiresAt: 0 }),
    event("paid-unknown", { periodType: "normal", netProceeds: null }),
  ], attrs, asOf);
  assert.equal(report.checkpoints.hard[0].uncancelledTrials, 1);
  assert.equal(report.checkpoints.hard[1].uncancelledTrials, 0);
  for (const point of report.checkpoints.hard) {
    assert.equal(point.installs, 3);
    assert.equal(point.missingTrialExpiry, true);
    assert.equal(point.missingMoney, true);
  }

});

test("country slicing rebuilds the comparison, retaining anonymous transaction follow-ups", () => {
  const report = buildAppCountryComparisons({ appId: "versy", asOf, journey: null,
    countries: [{ country: "ES", proceeds: 0 }, { country: "FR", proceeds: 0 }, { country: "DE", proceeds: 0 }],
    installs: [install("es", { country: "ES" }), install("fr", { country: "FR" }), install("de", { country: "DE" })],
    attributes: new Map([["es", assignment({ country: "ES" })], ["fr", assignment({ country: "FR" })], ["de", assignment({ country: "DE" })]]),
    events: [event("es"), event("fr"), event("de"), event("", { originalTransactionId: "es", name: "cancellation", eventTs: start + 30 * hour })],
  });
  assert.equal(report.slices.ES.versyPaywallComparison!.checkpoints.hard[1].uncancelledTrials, 0);
  assert.equal(report.slices.FR.versyPaywallComparison!.checkpoints.hard[1].uncancelledTrials, 1);
  assert.equal(report.slices.DE.versyPaywallComparison!.status, "ready");
  assert.equal(report.slices.DE.versyPaywallComparison!.rows[0].conversions!.global.trials, 1);
  assert.ok(report.slices.DE.versyPaywallComparison!.noteExperiment!.day8!.fiftyFifty.every((row) => row.enrolled === 0));
  const html = renderToStaticMarkup(createElement(VersyPaywallComparisonPanel, { report: report.slices.ES.versyPaywallComparison! }));
  assert.ok(html.indexOf("Onboarding paywalls") < html.indexOf("Team note A/B test"));
  assert.match(html, /Onboarding A\/B test · Full \/ Verso \/ Shorter/);
  const paywallCard = html.slice(html.indexOf('id="versy-onboarding-paywalls"'), html.indexOf("Onboarding A/B test"));
  const rows = [...paywallCard.matchAll(/<tr class="([^"]*)"><th scope="row"[^>]*>([^<]+)<span[^>]*title="([^"]+)"/g)];
  assert.deepEqual(rows.map(([, classes, label]) => [label, classes.includes("analytics-hatched-row")]), [
    ["Hard Widget", false],
    ["Dismissible Widget", true],
    ["Bible Scroll · Current", true],
    ["Bible Scroll · Animations", true],
    ["Bible Scroll · Videos", true],
  ]);
  assert.match(rows[0][3], /^First recorded production entry/);
  const androidReport = buildVersyPaywallComparison([], [], new Map(), asOf, "android");
  const androidHtml = renderToStaticMarkup(createElement(VersyPaywallComparisonPanel, { report: androidReport, platform: "android" }));
  assert.doesNotMatch(androidHtml, /Hatched rows are retired|analytics-hatched-row/);
  assert.match(html, /Installed on v1\.2\.6\+/);
  assert.doesNotMatch(html, /7-day trials|excludes Mexico/);
  assert.doesNotMatch(html, /<details|<summary/);
  assert.match(renderToStaticMarkup(createElement(VersyPaywallComparisonPanel, { report: null })), /comparison is unavailable/);
});


test("v2 Scroll demos retain distinct revenue, nonpayers and immutable Welcome attribution", () => {
  const attrs = new Map<string, Record<string, string>>();
  for (const flow of ["scroll_the_bible_animations", "scroll_the_bible_videos"]) {
    for (const suffix of ["paid", "free"]) attrs.set(`${flow}-${suffix}`, assignment({
      onboarding_experiment_id: "scroll_the_bible_v2", onboarding_variant: flow,
      [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: enrollment({ variant: flow, paywall: flow, variantCount: 4 }),
    }));
  }
  const report = buildVersyPaywallComparison([...attrs.keys()].map((id) => install(id)), [
    event("scroll_the_bible_animations-paid", { periodType: "normal", netProceeds: 12 }),
    event("scroll_the_bible_videos-paid", { periodType: "normal", netProceeds: 24 }),
  ], attrs, asOf);
  assert.equal(report.rows.find((r) => r.version === "bible_scroll")!.installs, 0);
  for (const [suffix, proceeds] of [["animations", 12], ["videos", 24]] as const) {
    const row = report.rows.find((r) => r.version === `bible_scroll_${suffix}`)!;
    assert.equal(row.installs, 2);
    assert.equal(row.conversions!.global.proceeds, proceeds);
    assert.ok(report.noteExperiment!.day8!.fiftyFifty.filter((candidate) => candidate.flow === `scroll_the_bible_${suffix}`).every((candidate) => candidate.enrolled === 0));
  }
});
