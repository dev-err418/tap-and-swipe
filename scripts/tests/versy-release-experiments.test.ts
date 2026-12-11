import assert from "node:assert/strict";
import test from "node:test";
import { buildVersyReleaseReport, RELEASE_EXPERIMENT_DAY as DAY, VERSY_PAYWALL_PRESENTATION_EXPERIMENT, type ReleaseExposure, type ReleaseTransaction } from "../../lib/versy-release-experiments";
import { parseVersyReleaseAssignment, versyReleaseAttribute } from "../../lib/versy-release-assignment";

const start = Date.UTC(2026, 11, 6);
const layout = "versy_bottom_tabs_v1";
const paywall = "versy_paywall_access_140_v1";
const exposure = (user: string, experiment: string, variant: string, enrolledAt = start, sessions = 2): ReleaseExposure => ({
  user, experiment, variant, enrolledAt, sessions,
});
const tx = (appUserId: string | null, id: string, at: number, proceeds: number | null,
  details: Partial<ReleaseTransaction> = {}): ReleaseTransaction => ({
  appUserId, originalTransactionId: "chain", transactionId: id, at, proceeds, revision: at, refund: false, trial: false, ...details,
});

test("post-exposure ARPU includes nonpayers, unique paid users, and ID-linked refunds", () => {
  const report = buildVersyReleaseReport([
    exposure("a", layout, "bottom_tabs"), exposure("b", layout, "bottom_tabs", start, 0),
    exposure("a", paywall, "soft", start - DAY, 4), exposure("c", layout, "control", start + 5 * DAY, 1),
  ], [
    tx("a", "pre", start - 60, 10),
    tx("a", "charge", start + DAY, 20),
    tx("a", "charge", start + DAY, 22, { revision: start + 2 * DAY }),
    tx(null, "charge", start + 2 * DAY, -22, { refund: true }),
    tx(null, "pre", start + 2 * DAY, -10, { refund: true }),
    tx("a", "trial", start + 3 * DAY, 0, { trial: true }),
    tx("a", "renewal", start + 9 * DAY, 11),
  ], start + 10 * DAY);
  const [tabs, control] = report.experiments[0].rows;
  assert.equal(tabs.proceeds, 11);
  assert.equal(tabs.arpu, 5.5);
  assert.equal(tabs.proceedsVariance, 60.5);
  assert.deepEqual(tabs.run, { firstAt: start, asOf: start + 10 * DAY });
  assert.equal(tabs.arpuD8, 0);
  assert.equal(tabs.paid, 1);
  assert.equal(tabs.paidRate, 0.5);
  assert.equal(tabs.refundedUsers, 1);
  assert.equal(tabs.refundRate, 1);
  assert.equal(tabs.trials, 1);
  assert.equal(tabs.sessionsPerUserDay, 0.1);
  assert.equal(control.arpuD8, null);
  assert.equal(control.sessionsPerUserDay, 0.2);
  assert.equal(control.refundRate, null);
  assert.equal(report.experiments[1].rows[0].proceeds, 11);
});

test("conflicting variants, incomplete money and the 30-day observation limit stay distinct", () => {
  const report = buildVersyReleaseReport([
    exposure("active", layout, "bottom_tabs", start, 6),
    exposure("active", layout, "bottom_tabs", start, 6),
    exposure("conflict", layout, "bottom_tabs"),
    exposure("conflict", layout, "control"),
    exposure("unknown", layout, "control"),
  ], [
    tx("active", "too-late", start + 30 * DAY, 20),
    tx("unknown", "missing", start + DAY, null),
  ], start + 35 * DAY);
  assert.equal(report.experiments[0].excludedConflicts, 1);
  const [tabs, control] = report.experiments[0].rows;
  assert.equal(tabs.users, 1);
  assert.equal(tabs.arpu, 0);
  assert.equal(tabs.sessionsPerUserDay, 0.2);
  assert.equal(control.arpu, null);
  assert.equal(control.proceedsVariance, null);
  assert.equal(control.refundRate, null);
});

test("missing ledger preserves engagement and no exposure gives empty configured rows", () => {
  const result = buildVersyReleaseReport([exposure("a", paywall, "hard")], null, start + DAY);
  assert.equal(result.status, "ready");
  assert.equal(result.experiments[1].rows[1].arpu, null);
  assert.equal(result.experiments[1].rows[1].sessionsPerUserDay, 2);
  const empty = buildVersyReleaseReport([], [], start);
  assert.equal(empty.status, "empty");
  assert.deepEqual(empty.experiments.map(({ rows }) => rows.map(({ allocation }) => allocation)),
    [[70, 30], [50, 50], [50, 50], [25, 25, 25, 25], [50, 50]]);
  assert.ok(empty.experiments.every(({ rows }) => rows.every((row) => row.run === undefined)));
});

test("onboarding paywall presentation reads its own Superwall exposure and groups revenue separately", () => {
  const experiment = VERSY_PAYWALL_PRESENTATION_EXPERIMENT;
  const variants = ["timeline", "centered_offer", "subscriber_headline", "animated_scroll"];
  const assignments = variants.map((variant, index) => {
    const user = `reader-${index}`;
    const record = {
      schema: 1, environment: "production", experiment,
      assignment: { variant, enrolledAt: start, firstSessionAt: start, sessions: 1 },
    };
    const parse = (environment: string) => parseVersyReleaseAssignment({
      appUserId: user,
      key: versyReleaseAttribute(experiment),
      value: JSON.stringify({ ...record, environment }),
    }, experiment, variants, start - DAY, start + 9 * DAY);
    assert.equal(parse("development"), null);
    assert.equal(parse("production")?.variant, variant);
    return exposure(user, experiment, variant);
  });
  const report = buildVersyReleaseReport([
    ...assignments, exposure("reader-1", paywall, "hard"),
  ], [
    tx("reader-0", "pre-exposure", start - 1, 50),
    tx("reader-1", "annual", start + 7 * DAY, 25),
  ], start + 9 * DAY);
  const presentation = report.experiments.find(({ id }) => id === experiment);
  assert.deepEqual(presentation?.rows.map(({ id, users, arpuD8 }) => [id, users, arpuD8]), [
    ["timeline", 1, 0], ["centered_offer", 1, 25], ["subscriber_headline", 1, 0], ["animated_scroll", 1, 0],
  ]);
});

test("pre-migration days do not count as inactive days in the Superwall session rate", () => {
  const result = buildVersyReleaseReport([
    { ...exposure("migrated", paywall, "soft"), sessionsFrom: start + 3 * DAY },
    { ...exposure("legacy-soft", paywall, "soft", start, 0), sessionsFrom: null },
    { ...exposure("legacy-hard", paywall, "hard", start, 0), sessionsFrom: null },
  ], [], start + 5 * DAY, []);
  const [soft, hard] = result.experiments[1].rows;
  assert.deepEqual([soft.users, soft.sessions, soft.sessionsPerUserDay], [2, 2, 1]);
  assert.deepEqual([hard.users, hard.sessions, hard.sessionsPerUserDay], [1, null, null]);
});

test("weekly and monthly retain separate cohorts and count all post-exposure revenue", () => {
  const billing = "versy_paywall_weekly_monthly_v1";
  const result = buildVersyReleaseReport([
    exposure("w", billing, "weekly"), exposure("m", billing, "monthly"),
    exposure("m", paywall, "soft"),
  ], [tx("w", "weekly", start + DAY, 6), tx("m", "annual", start + DAY, 29)], start + 9 * DAY);
  const [weekly, monthly] = result.experiments[2].rows;
  assert.deepEqual([weekly.id, weekly.users, weekly.arpuD8], ["weekly", 1, 6]);
  assert.deepEqual([monthly.id, monthly.users, monthly.arpuD8], ["monthly", 1, 29]);
});

test("soft upgrade placement counts only the first verified subscription start per soft user", () => {
  const initial = { name: "initial_purchase" };
  const purchase = (owner: string, id: string, chain: string, placement: string, environment = "production", variant = "bible_widget") => ({
    appUserId: owner,
    key: `gp1_t_${id}`,
    value: JSON.stringify({
      context: {
        schema: 1, environment, experiment: "versy_onboarding_outcomes_v3",
        experimentName: "Versy", variant, variantName: "Bible Widget", paywall: "bible_widget",
        language: "en", randomized: false, assignedAt: start, variantCount: 3, expectedProduct: "yearly",
        placement, viewedAt: start + 1, reachedAt: start + 1,
      },
      productID: "yearly", startedAt: start + 2, purchasedAt: start + 3,
      transactionID: id, originalTransactionID: chain,
    }),
  });
  const result = buildVersyReleaseReport([
    exposure("reader", paywall, "soft"),
    exposure("christmas", paywall, "soft"),
    exposure("theme", paywall, "soft"),
    exposure("hard", paywall, "hard"),
    exposure("learn", paywall, "soft"),
    exposure("gift", paywall, "soft"),
    exposure("conflicting", paywall, "soft"),
    exposure("conflicting", paywall, "hard"),
    exposure("renewal", paywall, "soft"),
    exposure("late", paywall, "soft"),
  ], [
    tx("reader", "100", start + DAY, 0, { ...initial, trial: true, originalTransactionId: "100" }),
    tx("reader", "100", start + DAY, 0, { ...initial, trial: true, originalTransactionId: "100" }),
    tx("reader", "101", start + 8 * DAY, 8, { name: "renewal", originalTransactionId: "100" }),
    tx("reader", "102", start + 9 * DAY, 10, { ...initial, originalTransactionId: "102" }),
    tx("christmas", "200", start + DAY, 8, { ...initial, originalTransactionId: "200" }),
    tx("theme", "300", start + DAY, 8, { ...initial, originalTransactionId: "300" }),
    tx("hard", "400", start + DAY, 8, initial),
    tx("learn", "410", start + DAY, 0, { ...initial, trial: true, originalTransactionId: "410" }),
    tx("gift", "420", start + DAY, 24, { ...initial, originalTransactionId: "420" }),
    tx("conflicting", "500", start + DAY, 8, initial),
    tx("renewal", "600", start + DAY, 8, { name: "renewal" }),
    tx("late", "700", start + 30 * DAY, 8, initial),
  ], start + 31 * DAY, [
    purchase("reader", "100", "100", "reading_plans_upgrade"),
    purchase("reader", "102", "102", "themes_upgrade"),
    purchase("christmas", "200", "200", "christmas_reading_upgrade"),
    purchase("wrong_owner", "300", "300", "themes_upgrade"),
    purchase("theme", "300", "300", "themes_upgrade", "sandbox"),
    purchase("learn", "410", "410", "onboarding_bible_widget", "production", "bible_widget_learn"),
    purchase("gift", "420", "420", "onboarding_recovery"),
  ]);

  const origins = new Map(result.softPaywallUpgrades.rows.map((row) => [row.placement, [row.starts, row.trials, row.paid]]));
  assert.equal(result.softPaywallUpgrades.status, "ready");
  assert.deepEqual(origins.get("reading_plans_upgrade"), [1, 1, 1]);
  assert.deepEqual(origins.get("christmas_reading_upgrade"), [1, 0, 1]);
  assert.deepEqual(origins.get("themes_upgrade"), [0, 0, 0]);
  assert.deepEqual(origins.get("unknown"), [1, 0, 1]);
  assert.deepEqual(origins.get("onboarding_bible_widget_learn"), [1, 1, 0]);
  assert.deepEqual(origins.get("onboarding_recovery"), [1, 0, 1]);
  assert.equal(result.softPaywallUpgrades.rows.find((row) => row.placement === "reading_plans_upgrade")?.surface, "In-app");
  assert.equal(result.softPaywallUpgrades.rows.find((row) => row.placement === "onboarding_bible_widget_learn")?.surface, "Onboarding");
  assert.equal(result.softPaywallUpgrades.rows.find((row) => row.placement === "unknown")?.surface, "Unknown");
  assert.equal(result.softPaywallUpgrades.rows.reduce((sum, row) => sum + row.starts, 0), 5);
  assert.equal(buildVersyReleaseReport([], [], start, []).softPaywallUpgrades.status, "empty");
  assert.equal(buildVersyReleaseReport([], [], start).softPaywallUpgrades.status, "unavailable");
});
