import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import Loading from "../../app/analytics/loading";
import { ReadinessIndicator } from "../../components/analytics/ExperimentStats";
import { assess } from "../../lib/versy-lab-readiness";
import ProductPulse from "../../components/analytics/ProductPulse";
import { labRuns } from "../../lib/versy-lab";
import { loadTestModule } from "./helpers/load-test-module";

type Page = { default(props: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactElement> };

function pageFor(viewer: { canManage: boolean } | null) {
  const { default: page } = loadTestModule<Page>("app/analytics/page.tsx", {
    "@/lib/analytics-session": { getAnalyticsViewer: async () => viewer },
    "@/lib/versy-lab": { labRuns },
    "@/components/analytics/ProductPulse": { __esModule: true, default: ProductPulse },
    "next/navigation": {
      redirect: (url: string) => { throw new Error("redirect:" + url); },
      notFound: () => { throw new Error("not-found"); },
    },
  });
  return (params: Record<string, string | undefined> = {}) => page({ searchParams: Promise.resolve(params) });
}

test("only the owner can see the Versy register, including via old bookmarks", async () => {
  await assert.rejects(pageFor(null)(), /redirect:\/login\?redirect=analytics/);
  for (const app of ["", "poky", "versy"]) {
    await assert.rejects(pageFor({canManage: false})({app}), /not-found/);
  }
});

test("analytics renders only Product pulse, with one loading ring per active run and iOS first", async () => {
  const page = pageFor({canManage: true});
  const html = renderToStaticMarkup(await page());
  assert.match(html, /Product pulse/);
  for (const params of [{tab:"product"}, {tab:"appsprint"}, {app:"versy"}, {app:"poky"}, {site:"community"}]) {
    assert.equal(renderToStaticMarkup(await page(params)), html);
  }
  assert.doesNotMatch(html, /Detailed report|Versy experiments|New experiment|Search experiment|Busiest/);
  const rows = [...html.matchAll(/<summary>(.*?)<\/summary>/g)].map(m => m[1]);
  assert.equal(rows.length, labRuns.filter(r => !r.analyzed).length);
  assert.ok(rows.every(row => row.includes("pp-loading") && row.includes("aria-label=")));
  const platforms = rows.map(row => row.includes(">iOS<") ? "ios" : "android");
  assert.ok(platforms.includes("ios") && platforms.includes("android"));
  assert.deepEqual(platforms, [...platforms].sort().reverse());
  assert.doesNotMatch(renderToStaticMarkup(await page({platform:"android"})), />iOS<\/span>/);
});

test("loading uses the dashboard cards and the same experiment row grid", () => {
  const html = renderToStaticMarkup(createElement(Loading));
  assert.equal(html.match(/pp-card/g)?.length, 4);
  assert.match(html, /pp-skeleton-row/);
  assert.match(html, /aria-busy="true"/);
});

test("the clock clears after seven days even when the sample is still short", () => {
  const run = labRuns[0];
  const firstAt = Date.parse("2026-12-07");
  const ring = (days:number) => {
    const readiness = assess(run, [{experiment:run.id, variant:run.plan!.control, firstAt, users:8,
      eligible:4, successes:1, proceeds:null, variance:null}], firstAt + days*86400000);
    return renderToStaticMarkup(createElement(ReadinessIndicator, {readiness, sampleOnly:true, waitingForWeek:readiness.waitingForWeek}));
  };
  assert.match(ring(6), /Waiting for seven full days/);
  assert.match(ring(6), /<path /);
  assert.doesNotMatch(ring(7), /<path /);
  assert.match(ring(7), /Collecting eligible samples/);
});
