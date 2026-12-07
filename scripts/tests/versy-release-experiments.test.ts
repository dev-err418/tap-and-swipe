import assert from "node:assert/strict";
import test from "node:test";
import { buildVersyReleaseReport, RELEASE_EXPERIMENT_DAY as DAY, type ReleaseExposure, type ReleaseTransaction } from "../../lib/versy-release-experiments";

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
  assert.deepEqual(empty.experiments.map(({ rows }) => rows.map(({ allocation }) => allocation)), [[70, 30], [50, 50], [50, 50]]);
  assert.ok(empty.experiments.every(({ rows }) => rows.every((row) => row.run === undefined)));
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
