import assert from "node:assert/strict";
import { test } from "node:test";
import { versyReleaseAttribute } from "../../lib/versy-release-assignment";
import { buildWidgetGuideReport, WIDGET_GUIDE_EXPERIMENT, WIDGET_GUIDE_WINDOW_MS } from "../../lib/versy-widget-guide-experiment";

const asOf = Date.parse("2026-12-20T12:00:00Z");
const first = asOf - WIDGET_GUIDE_WINDOW_MS;
const previous = "legacy_half_phone";
const continuous = "continuous_lock_screen";

function observed(user: string, variant: string, enrolledAt: number, widgetInstalledAt?: number, environment = "production") {
  return {
    appUserId: user,
    key: versyReleaseAttribute(WIDGET_GUIDE_EXPERIMENT),
    value: JSON.stringify({ schema: 1, environment, experiment: WIDGET_GUIDE_EXPERIMENT,
      assignment: { variant, enrolledAt, widgetInstalledAt } }),
  };
}

test("D7 add widget rate uses only mature exposures and conversions", () => {
  const { status, rows } = buildWidgetGuideReport([
    observed("install", previous, first, asOf),
    observed("no-install", previous, first - 2000, asOf - 1000),
    observed("early", previous, first + 1000, first + 2000),
    observed("new", continuous, first + 1000, asOf),
  ], asOf);
  assert.equal(status, "ready");
  assert.equal(rows[0].users, 3);
  assert.equal(rows[0].installed, 2);
  assert.equal(rows[0].matureUsers, 2);
  assert.equal(rows[0].installRateD7, 1 / 2);
  assert.equal(rows[1].installRateD7, null);
});

test("empty, unavailable and ineligible attributes are distinct", () => {
  assert.equal(buildWidgetGuideReport([], asOf).status, "empty");
  assert.equal(buildWidgetGuideReport([], asOf, "unavailable").status, "unavailable");
  assert.equal(buildWidgetGuideReport([
    observed("sandbox", continuous, first, undefined, "sandbox"), observed("future", previous, asOf + 1),
    observed("invalid", "unknown", first), { ...observed("wrong-key", previous, first), key: "other" },
    { ...observed("invalid-json", previous, first), value: "{" },
  ], asOf).status, "empty");
});

test("duplicate updates count once and conflicting assignments do not enter either arm", () => {
  const { rows } = buildWidgetGuideReport([
    observed("one", previous, first), observed("one", previous, first, asOf),
    observed("two", previous, first), observed("two", continuous, first, asOf),
    observed("two", previous, first),
  ], asOf);
  assert.equal(rows[0].users, 1);
  assert.equal(rows[0].installed, 1);
  assert.equal(rows[1].users, 0);
});

test("widget guide D8 APPU includes non-payers and excludes immature exposures and later charges", () => {
  const day = 86_400_000;
  const enrolled = asOf - 10 * day;
  const charge = { appUserId: "paid", originalTransactionId: "chain", transactionId: "charge", at: enrolled + day,
    revision: enrolled + day, name: "initial_purchase", refund: false, trial: false, proceeds: 24 };
  const { rows } = buildWidgetGuideReport([
    observed("paid", previous, enrolled), observed("free", previous, enrolled), observed("young", continuous, first),
  ], asOf, undefined, [
    charge, { ...charge, appUserId: null, refund: true, at: enrolled + 2 * day, proceeds: 4 },
    { ...charge, transactionId: "late", at: enrolled + 9 * day, proceeds: null },
    { ...charge, appUserId: "young", transactionId: "young-charge", at: first + day },
  ]);
  assert.deepEqual(rows[0].day8, { users: 2, proceeds: 20 });
  assert.deepEqual(rows[1].day8, { users: 0, proceeds: 0 });
});
