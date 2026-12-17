import test from "node:test";
import assert from "node:assert/strict";
import * as report from "../../lib/meta-ads/report";
import * as queries from "../../lib/meta-ads/queries";
import { loadTestModule } from "./helpers/load-test-module";

const now = Date.parse("2026-03-31T12:00:00Z");
const day = report.parisDay(now);
const cohort = (date: string, net: number): report.Cohort => ({
  platform: "ios", country: "FR", date, channel: "organic", net, installs: 5, trials: 1,
  paid: 1, starts: 1, converted: 1, missingMoney: 0, convertedNet: net,
});
const ad = (date: string, spend: number): report.Delivery => ({
  platform: "ios", country: "FR", date, id: "123", name: "Versy", spend,
});
function fixture() {
  const calls: string[] = [];
  const saved = new Map<string, report.Snapshot>();
  const analyticsSnapshot = Object.assign(async (key: string, load: () => Promise<report.Snapshot>) => {
    const data = await load();
    saved.set(key, data);
    return data;
  }, { peek: (key: string) => saved.get(key) });
  const api = loadTestModule<typeof import("../../lib/meta-ads/server")>("lib/meta-ads/server.ts", {
    "server-only": {},
    "../analytics-snapshot": { analyticsSnapshot },
    "./report": report, "./queries": queries,
    "../versy-cohort-query": { queryVersyCohorts: async (_key: string, sql: string) => {
      if (sql.includes("sessions AS")) { calls.push("sessions"); return []; }
      calls.push(sql.includes("FROM (SELECT * FROM installs") ? "live" : "history");
      return [cohort(report.parisDay(Date.now()), 1)];
    }},
    "../versy-meta-delivery": {
      loadCampaignDelivery: async (start: string, end: string) => {
        calls.push(start === end ? "today" : "delivery");
        return { totals: [], markets: [] };
      },
      fetchExchangeRates: async () => {
        calls.push("rates");
        return { [report.parisDay(Date.now())]: 1 };
      },
    },
  }, { SUPERWALL_VERSY_API_KEY: "test" });
  return { api, calls };
}

test("scheduled history isolates sessions, historical delivery and FX from each subsequent reload", async () => {
  const { api, calls } = fixture();
  await api.refreshMetaHistory();
  assert.deepEqual(calls, ["delivery", "rates", "history", "sessions"]);
  calls.length = 0;
  for (let i = 0; i < 2; i++) assert.equal((await api.getMetaAds(true)).stale, false);
  assert.deepEqual(calls, ["today", "live", "today", "live"]);
});

test("replaces all open trial days, removes disappearing rows, retains closed cohorts and coverage", () => {
  const { api } = fixture();
  const closed = "2026-03-22", open = "2026-03-23";
  const history: report.Snapshot = {
    historyStart: "2026-01-30", time: now - 60_000, rates: {}, activity: [],
    cohorts: [cohort(closed, 5), cohort(open, 2), cohort("2026-03-25", 4), cohort(day, 1)],
    delivery: [ad(closed, 7), ad(day, 8)], incomplete: [closed + "/123", day + "/123"],
  };
  const snapshot = api.mergeLive(history, now, { delivery: [ad(day, 11)], incomplete: [] },
    [cohort(open, 9), cohort(day, 3)]);
  assert.deepEqual(Array.from(snapshot.cohorts, r => r.net), [5, 9, 3]);
  assert.deepEqual(Array.from(snapshot.delivery, r => r.spend), [7, 11]);
  assert.deepEqual(Array.from(snapshot.incomplete), [closed + "/123"]);
  assert.equal(snapshot.activity, history.activity);
  assert.equal(history.cohorts.length, 4);
  assert.throws(() => api.mergeLive(history, now + 86400000, history, []));
  assert.throws(() => api.mergeLive(history, now, {delivery: [], incomplete: []}, [cohort(closed, 5)]));
});

test("the live cutoff uses 192 elapsed hours even across the Paris spring clock change", () => {
  const { api } = fixture();
  const time = Date.parse("2026-03-30T22:30Z");
  const history = { time, historyStart: "", cohorts: [], rates: {}, delivery: [], incomplete: [] };
  assert.equal(report.parisDay(time), "2026-03-31");
  const since = report.parisDay(time - 192 * 3600000);
  assert.equal(since, "2026-03-22");
  assert.equal(api.mergeLive(history, time, history, [cohort(since, 1)]).cohorts.length, 1);
  const sql = queries.liveCohortSql("2026-01-30", since);
  assert.match(sql, /SELECT \* FROM installs WHERE installed >= toDateTime64\('2026-03-22/);
  assert.doesNotMatch(sql, /events_hr_agg|sessions AS/);
  assert.throws(() => queries.liveCohortSql("2026-01-30", "bad"));
});
