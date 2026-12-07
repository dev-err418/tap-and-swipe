import assert from "node:assert/strict";
import { test } from "node:test";
import { buildWidgetGuideReport, widgetGuideExperimentQuery, WIDGET_GUIDE_WINDOW_MS } from "../../lib/versy-widget-guide-experiment";

const asOf = Date.parse("2026-12-20T12:00:00Z");
const first = asOf - WIDGET_GUIDE_WINDOW_MS;

test("D7 add widget rate uses only mature exposures and conversions", () => {
  const { status, rows } = buildWidgetGuideReport([
    ["legacy_half_phone", "18", "6", "11", "2", String(first)],
    ["continuous_lock_screen", 20, 7, 0, 0, first + 1000],
  ], asOf);
  assert.equal(status, "ready");
  assert.equal(rows[0]?.installed, 6);
  assert.equal(rows[0]?.installRateD7, 2 / 11);
  assert.equal(rows[1]?.installRateD7, null);
});

test("empty, unavailable and invalid data are distinct", () => {
  assert.equal(buildWidgetGuideReport([], asOf).status, "empty");
  assert.equal(buildWidgetGuideReport([], asOf, "unavailable").status, "unavailable");
  assert.throws(() => buildWidgetGuideReport([["continuous_lock_screen", 2, 1, 0, 1, first]], asOf));
});

test("the cohort query pairs install outcomes with the same eligible enrollment", () => {
  const sql = widgetGuideExperimentQuery(asOf);
  assert.match(sql, /GROUP BY userId, variant, cohortStart\s+HAVING exposures > 0/);
  assert.match(sql, /HAVING uniqExact\(variant\) = 1/);
  assert.match(sql, new RegExp(`cohortStart \\+ ${WIDGET_GUIDE_WINDOW_MS}`));
  assert.match(sql, /properties.app_environment = 'production'/);
});
