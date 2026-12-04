import assert from "node:assert/strict";
import test from "node:test";
import { buildSousouAnalytics } from "../../lib/sousou-analytics";

const start = 10;
const end = 20;
const asOf = 30;
const install = (appUserId: string, appVersion: string, installedAt = 12) => ({ appUserId, appVersion, installedAt });
const attributes = (started = false, completed = false, environment = "production") => ({
  sousou_tracking_environment: environment,
  sousou_onboarding_welcome_spending_screen_seen: String(started),
  sousou_onboarding_completed: String(completed),
});
type Event = Parameters<typeof buildSousouAnalytics>[1][number];
const transaction = (fields: Partial<Event> = {}): Event => ({
  appUserId: "buyer", originalTransactionId: "original", transactionId: "first", name: "initial_purchase",
  periodType: "trial", isRefund: false, netProceeds: 0, eventTs: 15, attributionTs: 15, expiresAt: 22,
  ...fields,
});

test("Sousou groups new production users by first version and joins later charges and refunds", () => {
  const report = buildSousouAnalytics([
    install("buyer", "1.1", 16), install("buyer", "1.0"), install("nonpayer", "1.0"),
    install("new", "1.1"), install("debug", "1.1"), install("unmarked", "1.1"),
    install("outside", "1.1", end), install("unknown", ""),
  ], [
    transaction(),
    transaction({ appUserId: "", name: "renewal", periodType: "normal", transactionId: "renewal", netProceeds: 10, eventTs: 23, attributionTs: 23 }),
    transaction({ appUserId: "", name: "renewal", periodType: "normal", transactionId: "renewal", netProceeds: 12, eventTs: 23, attributionTs: 24 }),
    transaction({ appUserId: "", name: "cancellation", periodType: "normal", transactionId: "renewal", isRefund: true, netProceeds: -2, eventTs: 25 }),
  ], new Map([
    ["buyer", attributes(false, true)], ["nonpayer", attributes(true)], ["new", attributes()],
    ["debug", attributes(true, true, "development")], ["outside", attributes(true, true)], ["unknown", attributes()],
  ]), start, end, asOf);
  assert.equal(report.status, "ready");
  assert.deepEqual(report.onboarding, { started: 2, completed: 1 });
  assert.deepEqual(report.versions.map((row) => row.version), ["1.1", "1.0", "unknown"]);
  assert.equal(report.versions[0].installs, 1);
  assert.deepEqual(report.versions[1], { version: "1.0", installs: 2, started: 2, completed: 1, trials: 1, paid: 1, paidRate: 0.5, arpu: 5 });
});

test("an attributed charge with a missing amount leaves paid conversion and ARPU unavailable", () => {
  const report = buildSousouAnalytics([install("buyer", "1.0")], [transaction({ periodType: "normal", netProceeds: null })],
    new Map([["buyer", attributes()]]), start, end, asOf);
  assert.equal(report.versions[0].paidRate, null);
  assert.equal(report.versions[0].arpu, null);
});

test("the current variant uses its own starters and records completion separately from Plan ready", () => {
  const report = buildSousouAnalytics([install("finished", "1.1"), install("ready", "1.1"), install("older", "1.0")], [], new Map([
    ["finished", { ...attributes(true, true), onboarding_variant: "personalized_plan_v3", sousou_onboarding_ready_screen_seen: "true" }],
    ["ready", { ...attributes(true), onboarding_variant: "personalized_plan_v3", sousou_onboarding_ready_screen_seen: "true" }],
    ["older", { ...attributes(true, true), onboarding_variant: "personalized_plan_v2", sousou_onboarding_welcome_planning_screen_seen: "true" }],
  ]), start, end, asOf);
  assert.deepEqual(report.onboarding, { started: 3, completed: 2 });
  assert.equal(report.journey?.variants.length, 1);
  const variant = report.journey!.variants[0];
  assert.equal(variant.key, "personalized_plan_v3");
  assert.equal(variant.assigned, 2);
  assert.equal(variant.completionShare, 0.5);
  assert.equal(variant.steps[0].users, 2);
  assert.deepEqual(variant.steps.slice(-2).map(({ label, users }) => [label, users]), [["Plan ready", 2], ["Completed", 1]]);
  assert.equal(variant.steps.some(({ attribute }) => attribute.includes("welcome_planning")), false);
});
