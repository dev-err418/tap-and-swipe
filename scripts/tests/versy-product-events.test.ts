import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProductActivity } from "../../components/analytics/VersyProductPanel";
import { emptyVersyProductReport } from "../../lib/versy-product-analytics";
import { readingReturns } from "../../lib/versy-activation";
import { activitySql, activityWindow, loadVersyActivity } from "../../lib/versy-product-events";
import { loadUserJourney, userJourneySql } from "../../lib/user-journey-queries";
import { ASSIGNED_KEY, userJourneyDefinition } from "../../lib/user-journey";

const now = new Date("2026-12-12T10:00:00Z");
const since = "2026-12-01 00:00:00";
const until = "2026-12-12 10:00:00";

test("Versy merges product events with saved visits by user without borrowing another route's screens", () => {
  const definition = userJourneyDefinition("versy")!;
  const sql = userJourneySql(51393, definition, since, until, true, true);
  assert.match(sql, /argMin\(route, priority\)/);
  assert.match(sql, /versy_onboarding_started/);
  assert.match(sql, /versy_onboarding_step_viewed/);
  assert.match(sql, /seen.eventRoute = cohort.variant/);
  assert.match(sql, /uniqExact\(appUserId\)/);
  assert.match(sql, /GROUP BY cohort.appUserId, cohort.variant, cohort.version, cohort.country/);
  assert.doesNotMatch(userJourneySql(58115, definition, since, until), /sw.events_rep/);
});

test("saved enrollment and reach survive a product analytics outage", async () => {
  const queries: string[] = [];
  const report = await loadUserJourney(async <T>(sql: string) => {
    queries.push(sql);
    if (sql.includes("sw.events_rep")) throw new Error("unavailable");
    return [
      { variant: "verso", key: ASSIGNED_KEY, users: "25" },
      { variant: "verso", key: "versy_journey_verso_welcome_screen_seen", users: "23" },
    ] as T[];
  }, "versy", 51393, since, until);
  assert.equal(queries.length, 2);
  assert.match(report.note ?? "", /saved screen history/);
  const verso = report.variants.find((row) => row.key === "verso");
  assert.equal(verso?.assigned, 25);
  assert.equal(verso?.steps[0].users, 23);
});

test("usage and upgrade SQL combine both sources inside distinct counts and respect Paris day boundaries", () => {
  assert.deepEqual(activityWindow("yesterday", now), {
    windowStart: "2026-12-10T23:00:00.000Z", windowEnd: "2026-12-11T23:00:00.000Z",
  });
  assert.equal(activityWindow("all", now).windowStart, "2026-12-05T23:00:00.000Z");
  const sql = activitySql(activityWindow("week", now));
  assert.match(sql, /uniqExactIf\(appUserId, action IN \('session_start', 'versy_daily_active'\)\)/);
  assert.match(sql, /uniqExactIf\(appUserId, action = 'upgrade'\)/);
  assert.match(sql, /versy_upgrade_verified[\s\S]+UNION ALL[\s\S]+gp1_t_/);
  assert.match(sql, /'context', 'environment'\) = 'production'/);
  assert.doesNotMatch(sql, /sw.events_rep FINAL/);
  assert.throws(() => activitySql({ windowStart: "2026-11-01", windowEnd: now.toISOString() }));
});

test("the dashboard keeps older observations while rollout-only measurements are absent", async () => {
  const superwall = await loadVersyActivity("week", async (): Promise<Record<string, string | number>[]> => [
    { kind: "day", bucket: "2026-12-11", active: "314", home: 0, reading: 0, saved: 0,
      plans: 0, widgets: 0, notifications: 0, completed: 0, instrumented: 0 },
    { kind: "placement", bucket: "home_crown", viewers: "41", checkouts: 0, upgrades: "3", trials: 0, instrumented: 0 },
  ], now);
  const report = { ...emptyVersyProductReport("unavailable", now, now), superwall };
  const html = renderToStaticMarkup(createElement(ProductActivity, { report }));
  assert.match(html, /314/);
  assert.match(html, /home crown/);
  assert.match(html, />3<\/td>/);
  assert.match(html, /—/);
  assert.doesNotMatch(html, />0<\/td>/);
  assert.match(html, /PostHog history is unavailable/);
});

test("reading retention weights users, counts a measured zero and excludes immature days", () => {
  const cohorts = [
    { size: 20, returned: [19, 3, 0, 0, 0, 0, 0, 2] },
    { size: 100, returned: [86, 0, null, null, null, null, null, null] },
    { size: 50, returned: [20, null] },
  ];
  assert.deepEqual(readingReturns(cohorts, 1), { eligible: 120, readers: 3 });
  assert.deepEqual(readingReturns(cohorts, 7), { eligible: 20, readers: 2 });
});
