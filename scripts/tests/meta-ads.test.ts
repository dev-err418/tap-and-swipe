import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import {
  change,
  dashboardSnapshot,
  datesFor,
  measures,
  periods,
  report,
  shift,
  type Snapshot,
  type Period,
} from "../../lib/meta-ads/report";
import { reportSql } from "../../lib/meta-ads/queries";
import { AdsReport, MetaAds } from "../../components/analytics/meta-ads/MetaAds";
import { loadTestModule } from "./helpers/load-test-module";

const time = Date.parse("2026-12-17T07:00Z");
const date = "2026-12-08";
const ad = { platform: "ios" as const, country: "FR", id: "1234567", name: "FR - iOS - Versy", date, spend: 60 };
const person = {
  platform: "ios" as const,
  country: "FR",
  channel: ad.id,
  date,
  installs: 100,
  starts: 10,
  paid: 4,
  trials: 8,
  converted: 2,
  convertedNet: 40,
  net: 100,
  missingMoney: 0,
};

function sample(): Snapshot {
  return {
    time,
    historyStart: "2026-10-18",
    rates: { [date]: 2 },
    incomplete: [],
    delivery: [ad],
    cohorts: [
      person,
      { ...person, channel: "organic", platform: "android", installs: 20 },
      { ...person, channel: "apple" },
    ],
  };
}

test("blends unattributed installs in active ad markets, never credits Apple or organic proceeds to a campaign", () => {
  const all = report(sample(), "mature", "");
  assert.equal(all.total.installs, 120);
  assert.equal(all.total.organic, 20);
  assert.equal(all.total.firstPayments, 40);
  assert.equal(measures(all.total).net, 100);
  assert.equal(measures(all.total).startCost, 3);
  assert.equal(measures(all.total).trialCost, 60 / 16);
  assert.equal(measures(all.total).roas, 100 / 60);
  assert.equal(all.markets[0].children.length, 2);
  assert.equal(measures(all.markets[0].children[0].numbers).net, 50);
  const android = report(sample(), "mature", "android");
  assert.equal(android.total.installs, 20);
  assert.equal(measures(android.total).roas, null);
  assert.equal(measures(android.total).appu, 2.5);
  assert.equal(measures(android.total).cpi, null);
});

test("date filters honor Paris midnight, full weeks and 192 elapsed hours across DST", () => {
  assert.deepEqual(
    Object.keys(periods).map((p) => datesFor(time, p as Period).length),
    [1, 1, 7, 4, 7, 14, 28, 30, 7],
  );
  assert.equal(datesFor(time, "previous")[0], "2026-12-07");
  assert.equal(datesFor(time, "mature").at(-1), date);
  assert.equal(datesFor(Date.parse("2026-04-05T22:30Z"), "mature").at(-1), "2026-03-27");
  assert.equal(datesFor(Date.parse("2026-12-16T22:59Z"), "mature").at(-1), "2026-12-07");
  assert.equal(report(sample(), "fourWeeks", "").daily.filter((d) => d.inProgress).length, 9);
});

test("each week sums proceeds and spend before dividing, regardless of filter", () => {
  const s = sample();
  const earlier = shift(date, -1);
  s.rates[earlier] = 1;
  s.delivery.push({ ...ad, date: earlier, spend: 20 });
  s.cohorts.push({ ...person, date: earlier, net: 60 });
  const data = report(s, "fourWeeks", "");
  assert.equal(data.daily.at(-1)?.id, "2026-12-17");
  assert.equal(data.weeks.length, 4);
  assert.equal(measures(data.weeks[2].numbers).roas, 2);
  assert.equal(data.weeks[2].inProgress, true);
  const html = renderToStaticMarkup(createElement(AdsReport, { snapshot: s, period: "today", platform: "" }));
  assert.match(html, /2 Dec – 8 Dec/);
  assert.match(html, /No matching ad markets/);
  assert.equal(html.match(/role="img"/g)?.length, 32);
});

test("incomplete coverage suppresses only affected spend or revenue ratios", () => {
  const s = sample();
  s.incomplete = [date + "/" + ad.id];
  const a = measures(report(s, "mature", "").total);
  assert.deepEqual([a.cpi, a.roas, a.trialCost, a.net], [null, null, null, 100]);
  s.incomplete = [];
  s.cohorts[0] = { ...person, missingMoney: 1 };
  const b = measures(report(s, "mature", "").total);
  assert.deepEqual([b.net, b.appu, b.roas, b.cpi], [null, null, null, 0.5]);
  assert.equal(change(1, 0), null);
  assert.equal(change(0, 5), -1);
});

test("country changes require daily spend in both periods, summary uses each period's own markets", () => {
  const s = sample();
  s.delivery = Array.from({ length: 14 }, (_, i) => ({ ...ad, date: shift(date, -i) }));
  const prior = shift(date, -7);
  s.cohorts.push({ ...person, date: prior }, { ...person, date: prior, country: "ES" });
  s.rates[prior] = 1;
  assert.ok(report(s, "mature", "").markets[0].previous);
  s.delivery.pop();
  s.delivery.push({ ...ad, date: prior, country: "ES" });
  const data = report(s, "mature", "");
  assert.equal(data.markets.length, 1);
  assert.equal(data.markets[0].previous, undefined);
  assert.equal(data.previousTotal?.installs, 200);
});

test("DAU and paid returns have independent coverage, missing sessions never become zero", () => {
  const s = sample();
  s.activity = Array.from({ length: 15 }, (_, i) => ({
    date: shift("2026-12-02", i),
    platform: "ios",
    country: "FR",
    active: 10,
    paidRetained: i === 0 ? 1 : 0,
    incomplete: 0,
  }));
  const summary = () => report(s, "mature", "ios").total;
  assert.equal(summary().dau, 10);
  assert.equal(summary().paidRetentionD7, 0.25);
  assert.equal(report(s, "mature", "").total.dau, null);
  s.activity[14].incomplete = 1;
  assert.equal(summary().paidRetentionD7, null);
  assert.equal(summary().dau, 10);
  s.activity[14].incomplete = 0;
  s.activity[0].incomplete = 1;
  assert.equal(summary().dau, null);
  assert.equal(summary().paidRetentionD7, 0.25);
});

test("both fixed Superwall reports use bounded production data and an elapsed billing window", () => {
  for (const sql of [reportSql(date), reportSql(date, { start: date, end: "2026-12-17" })]) {
    assert.doesNotMatch(sql, /__(START|END|SINCE)__/);
    assert.match(sql, /ts > toStartOfHour\(now\(\) - INTERVAL 167 HOUR\)/);
    assert.match(sql, /applicationId IN \(51393,58115\) AND isSandbox=0/);
    assert.match(sql, /l.occurred < p.installed_ms\+691200000/);
    assert.match(sql, /LIMIT 50000 FORMAT JSON/);
  }
});

test("the report endpoint checks owner access before touching sources and keeps responses private", async () => {
  let authorized = false,
    loads = 0;
  const { GET } = loadTestModule<typeof import("../../app/api/analytics/meta-ads/route")>(
    "app/api/analytics/meta-ads/route.ts",
    {
      "@/lib/analytics-session": { getPulseViewer: async () => ({ canManage: authorized }) },
      "@/lib/meta-ads/server": {
        getMetaAds: async (force: boolean) => {
          loads++;
          assert.ok(force);
          return { snapshot: sample(), stale: false };
        },
      },
    },
  );
  const call = () => GET(new NextRequest("https://analytics.versyapp.com/api/analytics/meta-ads?refresh=1"));
  assert.equal((await call()).status, 401);
  assert.equal(loads, 0);
  authorized = true;
  const response = await call();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(loads, 1);
});

test("Meta ads shares the Product pulse cards and result tables without the manual update toolbar", () => {
  const loading = renderToStaticMarkup(createElement(MetaAds));
  const ready = renderToStaticMarkup(
    createElement(AdsReport, { snapshot: sample(), period: "mature", platform: "" }),
  );
  assert.match(loading, /class="pp-caption">Ad spend, blended returns, and paid retention/);
  for (const html of [loading, ready]) {
    assert.doesNotMatch(html, />(By country|Daily breakdown|Daily ROAS)</);
    assert.equal(html.match(/class="pp-controls"/g)?.length, 1);
    assert.match(html, /pp-frame pp-overview/);
    assert.equal(html.match(/\bpp-card /g)?.length, 4);
    assert.equal(html.match(/class="pp-chart /g)?.length, 4);
    assert.doesNotMatch(html, /Updated |Refresh|How Metrics Work/);
  }
  assert.equal(ready.match(/data-slot="table"/g)?.length, 2);
  assert.match(ready, /aria-label="By country"/);
  assert.match(ready, /aria-label="Daily breakdown"/);
  assert.match(ready, /aria-label="Daily ROAS"/);
  assert.match(ready, /pp-results ads-results/);
  assert.match(ready, /pp-lift ads-return/);
});

test("the session query skips revenue aggregation and resolves reinstall ties just like the cohort query", () => {
  const sessions = reportSql(date, { start: date, end: "2026-12-17" });
  assert.doesNotMatch(sessions, /subscriptions AS|groupArrayIf|first_bill|LEFT JOIN attrs a ON toUInt64\(s\.app\)/);
  assert.match(sessions, /max\(in_window AND refund=0 AND ifNull\(price,0\)>0\) AS paying/);
  assert.match(reportSql(date), /subscriptions AS/);
  for (const sql of [sessions, reportSql(date)]) {
    assert.match(sql, /tuple\(priority,d.installed,d.uid,d.install_country\)/);
  }
});

test("smaller payloads preserve all reports, including coverage outside ad markets", () => {
  const s = sample();
  s.cohorts.push({ ...person, country: "JP" });
  s.activity = Array.from({ length: 15 }, (_, i) => {
    const row = { date: shift("2026-12-02", i), active: 3, paidRetained: 0, incomplete: 0 };
    return [
      { ...row, platform: "ios" as const, country: "FR", paidRetained: i === 0 ? 1 : 0 },
      { ...row, platform: "android" as const, country: "JP" },
      { ...row, platform: "android" as const, country: "ES", incomplete: i === 14 ? 1 : 0 },
    ];
  }).flat();
  const compact = dashboardSnapshot(s);
  assert.equal(compact.cohorts.length, 2);
  assert.equal(compact.activity?.length, 30);
  assert.equal(report(compact, "mature", "").total.dau, 3);
  assert.equal(report(compact, "mature", "").total.paidRetentionD7, null);
  for (const period of Object.keys(periods) as Period[]) {
    for (const platform of ["", "ios", "android"] as const) {
      assert.deepEqual(report(compact, period, platform), report(s, period, platform));
    }
  }
});

test("Meta ads reads saved data only for an owner and marks it as refreshing", async () => {
  let reads = 0;
  let viewer: { canManage: boolean } | null = null;
  const { default: page } = loadTestModule<typeof import("../../app/meta-ads/page")>("app/meta-ads/page.tsx", {
    "@/lib/analytics-session": { getPulseViewer: async () => viewer },
    "@/lib/meta-ads/server": { savedMetaAds: async () => { reads++; return sample(); } },
    "@/components/analytics/meta-ads/MetaAds": { MetaAds },
    "next/navigation": {
      redirect: () => { throw Error("redirect"); },
      notFound: () => { throw Error("not found"); },
    },
  });
  await assert.rejects(page(), /redirect/);
  viewer = { canManage: false };
  await assert.rejects(page(), /not found/);
  assert.equal(reads, 0);
  viewer = { canManage: true };
  const html = renderToStaticMarkup(await page());
  assert.equal(reads, 1);
  assert.match(html, /Refreshing saved results/);
  assert.match(html, /<table/);
  assert.doesNotMatch(html, /rel="preload" href="\/api\/analytics\/meta-ads/);
  assert.match(renderToStaticMarkup(createElement(MetaAds)), /rel="preload" href="\/api\/analytics\/meta-ads\?refresh=1"/);
});
