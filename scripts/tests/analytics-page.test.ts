import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement, type ReactElement } from "react";
import Loading from "../../app/analytics/loading";
import { ExperimentTable } from "../../components/analytics/ExperimentTable";
import { ExperimentDetails, ExperimentRegister } from "../../components/analytics/ExperimentRegister";
import { ReadinessIndicator } from "../../components/analytics/ExperimentStats";
import { assess } from "../../lib/versy-lab-readiness";
import { DashboardHeading } from "../../components/analytics/DashboardHeading";
import {ContentStudio} from "../../components/analytics/ContentStudio";
import { ConversionDetail, formatInstalls, formatRate } from "../../components/analytics/ConversionDetail";
import { ReelRadar } from "../../components/analytics/ReelRadar";
import ContentLoading from "../../app/content/loading";
import ProductPulse from "../../components/analytics/ProductPulse";
import { labRuns } from "../../lib/versy-lab";
import { loadTestModule } from "./helpers/load-test-module";

type Page = { default(props: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactElement> };

function pageFor(viewer: { canManage: boolean } | null) {
  const { default: page } = loadTestModule<Page>("app/analytics/page.tsx", {
    "@/lib/analytics-session": { getPulseViewer: async () => viewer },
    "@/lib/versy-lab": { labRuns },
    "@/lib/versy-lab-snapshots": {savedLabReports: async () => ({})},
    "@/components/analytics/ProductPulse": { __esModule: true, default: ProductPulse },
    "next/navigation": {
      redirect: (url: string) => { throw new Error("redirect:" + url); },
      notFound: () => { throw new Error("not-found"); },
    },
  });
  return (params: Record<string, string | undefined> = {}) => page({ searchParams: Promise.resolve(params) });
}

test("only the owner can see the Versy register, including via old bookmarks", async () => {
  await assert.rejects(pageFor(null)(), /redirect:https:\/\/analytics\.versyapp\.com\/login/);
  for (const app of ["", "poky", "versy"]) {
    await assert.rejects(pageFor({canManage: false})({app}), /not-found/);
  }
});

test("Content studio is an owner-only Reel workspace with the shared tools switcher", async () => {
  function contentPage(viewer: {canManage:boolean} | null) {
    return loadTestModule<{default():Promise<ReactElement>}>("app/content/page.tsx", {
      "@/lib/analytics-session": { getPulseViewer: async () => viewer },
      "@/components/analytics/DashboardHeading": { DashboardHeading },
      "@/components/analytics/ContentStudio": { ContentStudio },
      "next/navigation": {
        redirect: (url:string) => { throw new Error("redirect:"+url); },
        notFound: () => { throw new Error("not-found"); },
      },
    }).default();
  }
  await assert.rejects(contentPage(null), /redirect:https:\/\/analytics\.versyapp\.com\/login\?tool=content/);
  await assert.rejects(contentPage({canManage:false}), /not-found/);
  const html = renderToStaticMarkup(await contentPage({canManage:true}));
  assert.match(html, /Content studio/);
  assert.match(html, /data-state="on"[^>]*>This week</);
  assert.match(html, /data-state="on"[^>]*>Day</);
  assert.match(html, /aria-keyshortcuts="Meta\+K Control\+K"/);
  assert.match(html,/Sourcing.*Scheduled.*Iteration.*Published.*Next 7 days/);
  assert.doesNotMatch(html,/Product pulse|<form|Add reference|New draft|Schedule Reel/);
});

test("analytics renders only Product pulse, with one loading ring per launched active run and iOS first", async () => {
  const page = pageFor({canManage: true});
  const html = renderToStaticMarkup(await page());
  assert.match(html, /Product pulse/);
  assert.equal(html.match(/data-slot="toggle-group"/g)?.length, 3);
  assert.equal(html.match(/data-slot="select-trigger"/g)?.length, 2);
  assert.equal(html.match(/data-slot="card"/g)?.length, 5);
  for (const params of [{tab:"product"}, {tab:"appsprint"}, {app:"versy"}, {app:"poky"}, {site:"community"}]) {
    assert.equal(renderToStaticMarkup(await page(params)), html);
  }
  assert.doesNotMatch(html, /Detailed report|Versy experiments|New experiment|Search experiment|Busiest|Combinations|Toggle details|pp-shortcuts/);
  const rows = [...html.matchAll(/<summary>(.*?)<\/summary>/g)].map(m => m[1]);
  assert.equal(rows.length, labRuns.filter(r => !r.analyzed).length);
  const launched = labRuns.filter(run => run.launched && !run.analyzed);
  assert.equal(rows.filter(row => row.includes("pp-loading")).length, launched.length);
  for (const row of rows) {
    assert.ok(row.includes("aria-label="));
    assert.equal(row.includes("pp-loading"), !row.includes("Enrollment has not started."));
  }
  assert.ok(rows.every(row => /pp-platform"><svg[^>]*aria-hidden="true"/.test(row) && row.includes("pp-eta")));
  const platforms = rows.map(row => row.includes(">iOS<") ? "ios" : "android");
  assert.ok(platforms.includes("ios") && platforms.includes("android"));
  assert.deepEqual(platforms, [...platforms].sort().reverse());
  assert.doesNotMatch(renderToStaticMarkup(await page({platform:"android"})), />iOS<\/span>/);
});

test("the dashboard exposes a keyboard-accessible tools dialog without a search field", () => {
  const html = renderToStaticMarkup(createElement(ProductPulse, {runs:[], today:"2026-12-17", initialScope:"Everyone"}));
  assert.match(html, /aria-keyshortcuts="Meta\+K Control\+K"/);
  assert.match(html, /aria-haspopup="dialog"/);
  assert.match(html, />Tools</);
  assert.doesNotMatch(html, /type="search"|role="searchbox"/);
});

test("every platform run includes one question or hypothesis and hides setup details", () => {
  const sentences = new Intl.Segmenter("en", {granularity:"sentence"});
  for (const run of labRuns) {
    assert.equal([...sentences.segment(run.hypothesis)].length, 1, run.id);
    assert.match(run.hypothesis, /[.?]$/, run.id);
    const closed = renderToStaticMarkup(createElement(ExperimentRegister, {runs:[run], today:"2026-12-16"}));
    assert.doesNotMatch(closed, /pp-detail|<table/);
    const html = renderToStaticMarkup(createElement(ExperimentDetails, {run}));
    const hypothesis = renderToStaticMarkup(createElement("p", {className:"pp-hypothesis"}, run.hypothesis));
    assert.ok(html.includes('<footer class="pp-notes">' + hypothesis), run.id);
    assert.ok(!html.includes(run.id), run.id);
    assert.doesNotMatch(html, /Exposure ·|Ready 20|Launch 20|superwall\.com|Superwall ↗/);
  }
});

test("loading uses the dashboard cards and the same experiment row grid", () => {
  const html = renderToStaticMarkup(createElement(Loading));
  assert.equal(html.match(/\bpp-card /g)?.length, 4);
  assert.match(html, /pp-skeleton-row/);
  assert.match(html, /data-slot="skeleton"/);
  assert.match(html, /aria-busy="true"/);
});

test("Content studio loading keeps the empty workspace and both headers match the active tool", () => {
  const product = renderToStaticMarkup(createElement(Loading));
  const content = renderToStaticMarkup(createElement(ContentLoading));
  for (const html of [product,content]) {
    assert.match(html, /aria-busy="true"/);
    assert.match(html, /pp-page-progress/);
    assert.match(html, /aria-keyshortcuts="Meta\+K Control\+K"/);
  }
  assert.match(content, /Content studio/);
  assert.doesNotMatch(content, /Product pulse|pp-register|pp-grid|pp-chart|data-slot="skeleton"/);
  assert.doesNotMatch(product, /Content studio/);
});

test("expanded experiments reserve their actual variant and metric rows while loading", () => {
  for (const run of labRuns.filter(r => r.launched && r.plan)) {
    const html = renderToStaticMarkup(createElement(ExperimentDetails,{run}));
    assert.match(html, /Loading experiment data/);
    assert.match(html, /data-slot="skeleton"/);
    assert.match(html, /Refund rate/);
    assert.equal(html.match(/\bpp-plot\b/g)?.length, Object.keys(run.variants).length);
    assert.doesNotMatch(html, /pp-best|pp-up|pp-down|NaN|Infinity/);
  }
});

test("the clock clears after seven days even when the sample is still short", () => {
  const run = labRuns.find(r=>r.goal==="Widget opt-in")!;
  const firstAt = Date.parse("2026-12-07");
  const ring = (days:number) => {
    const readiness = assess(run, [{experiment:run.id, variant:run.plan!.control, firstAt, users:8,
      eligible:4, successes:1, proceeds:null, variance:null}], firstAt + days*86400000);
    return renderToStaticMarkup(createElement(ReadinessIndicator, {readiness, sampleOnly:true, waitingForWeek:readiness.waitingForWeek}));
  };
  assert.match(ring(6), /Waiting for seven full days/);
  assert.match(ring(6), /<path /);
  assert.match(ring(6), /visibility="hidden"/);
  assert.equal(ring(6).match(/<circle [^>]+>/)?.[0],ring(7).match(/<circle [^>]+>/)?.[0]);
  assert.doesNotMatch(ring(7), /<path /);
  assert.match(ring(7), /Collecting eligible samples/);
});

test("retention shows weekly days, supporting measures and missing coverage without a week clock", () => {
  const run = labRuns.find(r=>r.goal==="Retention")!;
  const firstAt = Date.parse("2026-12-07");
  const rows = [{experiment:run.id,variant:run.plan!.control,firstAt,users:100,eligible:10,
    successes:9,variance:2,proceeds:null,retention:{activeDays:22,sessions:35,
      d1:{eligible:80,returned:20},d7:{eligible:5,returned:1},reading:{eligible:0,days:0}}}];
  const readiness = assess(run,[],firstAt+86400000);
  const ring = renderToStaticMarkup(createElement(ReadinessIndicator,{readiness,sampleOnly:true,waitingForWeek:readiness.waitingForWeek}));
  assert.doesNotMatch(ring,/<path |Waiting for seven/);
  const table = renderToStaticMarkup(createElement(ExperimentTable,{run,rows,targets:readiness.targets,previews:{}}));
  assert.match(table,/Active days.*2\.20/);
  assert.match(table,/D1 return.*25\.0%/);
  assert.match(table,/D7 return.*20\.0%/);
  assert.match(table,/Sessions \/ day.*0\.50/);
  assert.match(table,/data-label="Reading days">—<\/td>/);
  rows[0].retention.reading={eligible:4,days:5};
  assert.match(renderToStaticMarkup(createElement(ExperimentTable,{run,rows,targets:readiness.targets,previews:{}})),/Reading days.*1\.25/);
});

test("lift curves use mature primary outcomes, shared scales and the registered control", () => {
  const firstAt = Date.parse("2026-12-01");
  const now = firstAt + 9 * 86400000;
  for (const goal of ["APPU","Retention","Widget opt-in"] as const) {
    const run = labRuns.find(r => r.goal === goal && Object.keys(r.variants).length === 2)!;
    const rows = Object.entries(run.variants).map(([variant,weight]) => {
      const control = variant === run.plan!.control;
      const n = weight * 2;
      return {variant,experiment:run.id,firstAt,users:n,eligible:n,successes:control ? 10 : 20,
        proceeds:goal === "APPU" ? (control ? n : n*1.25) : null, variance:goal === "Widget opt-in" ? null : 4,
        retention:goal === "Retention" ? {activeDays:(control ? 3 : 2)*n,sessions:4*n,
          d1:{eligible:n,returned:10},d7:{eligible:n,returned:10},reading:{eligible:0,days:0}} : undefined};
    });
    const stats = assess(run,rows,now);
    assert.equal(stats.comparisons.length,0);
    const challenger = rows.find(r=>r.variant!==run.plan!.control)!;
    const preview = stats.previews[challenger.variant];
    assert.equal(preview.difference,goal === "APPU" ? .25 : goal === "Retention" ? -1 : .1);
    const variance = goal === "Widget opt-in" ? .1*.9/100 + .2*.8/100 : rows.reduce((v,r)=>v+4/r.eligible,0);
    assert.ok(Math.abs(preview.standardError - Math.sqrt(variance)) < 1e-10);
    const table = renderToStaticMarkup(createElement(ExperimentTable,{run,rows,targets:stats.targets,previews:stats.previews}));
    assert.equal(table.match(/data-slot="table"/g)?.length, 2);
    assert.match(table,/· Control.*Observed difference from control/);
    assert.doesNotMatch(table,/Baseline|vs control|>Lower<|>Higher<|>Direct<|>24h eligible<|>Paid</);
    assert.match(table,/Trial start<.*Initial conversion<.*Paid rate<.*Refund rate</);
    assert.match(table,goal==="Retention" ? /pp-down/ : /pp-up/);
    assert.doesNotMatch(table,/NaN|Infinity/);
    assert.deepEqual(assess(run,rows,firstAt+86400000).previews,{});
    assert.deepEqual(assess(run,rows.map(r=>({...r,successes:1})),now).previews,{});
    assert.deepEqual(assess(run,[challenger],now).previews,{});
  }
});

test("the strongest observed rates are bold and refund rate ranks lower first", () => {
  const run = labRuns.find(r => r.field === "paywall_access")!;
  const rows = Object.keys(run.variants).map((variant,i) => ({
    variant, experiment:run.id, users:100,eligible:40,successes:5+i,proceeds:20+i,variance:2,
    day8:{users:40,paid:5+i},early:{users:80,trials:8+i,direct:4+i},refunds:{paid:10,refunded:1-i},
  }));
  const table = renderToStaticMarkup(createElement(ExperimentTable,{run,rows,targets:{soft:50,hard:50},previews:{}}));
  assert.match(table,/pp-best" data-label="Refund rate">0.00%/);
  assert.match(table,/pp-best" data-label="Trial start">11.25%/);
  assert.match(table,/pp-best" data-label="Initial conversion">6.25%/);
  assert.match(table,/pp-best" data-label="Paid rate">15.00%/);
  assert.match(table,/pp-primary pp-best" data-label="D8 net APPU">\$0.525/);
  assert.doesNotMatch(table,/pp-best" data-label="Exposed"/);
});

test("the data table precedes the compact notes and a completed sample has no remaining-count label", () => {
  const run = labRuns.find(r => r.report === "paywalls")!;
  const stats = assess(run,[],Date.now());
  const report = {status:"ready" as const,rows:[],asOf:"",progress:{[run.id]:{...stats,remaining:0,credited:stats.required!}}};
  const html = renderToStaticMarkup(createElement(ExperimentDetails,{run,report}));
  assert.match(html,/<\/table>.*pp-notes.*pp-hypothesis.*Sample ·.*Significance/);
  assert.doesNotMatch(html,/still needed|Pending|Baseline/);
});

test("every analytics tool renders a subtitle under its title", () => {
  for (const tool of ["product", "content", "meta-ads", "reel-radar"] as const) {
    const html = renderToStaticMarkup(createElement(DashboardHeading, { tool }));
    assert.match(html, /<\/h1><p class="pp-caption">[^<]+<\/p>/);
  }
});

test("Reel radar requires the owner and opens on all historical Reels with daily bars", async () => {
  const page = (viewer: {canManage:boolean} | null) =>
    loadTestModule<{default():Promise<ReactElement>}>("app/reel-radar/page.tsx", {
      "@/lib/analytics-session": { getPulseViewer: async () => viewer },
      "@/components/analytics/DashboardHeading": { DashboardHeading },
      "@/components/analytics/ReelRadar": { ReelRadar },
      "@/lib/versy-content/proceeds": { readBenchmarks: async () => undefined },
      "next/navigation": {
        redirect: (url:string) => { throw new Error("redirect:"+url); },
        notFound: () => { throw new Error("not-found"); },
      },
    }).default();
  await assert.rejects(page(null), /login\?tool=reel-radar/);
  await assert.rejects(page({canManage:false}), /not-found/);
  const html = renderToStaticMarkup(await page({canManage:true}));
  assert.match(html, /Reel radar/);
  assert.match(html, /data-state="on"[^>]*>All time</);
  assert.match(html, /data-state="on"[^>]*>Day</);
  assert.match(html, /Total views.*Organic downloads.*Conversion to downloads.*10k\+ Reels/);
  assert.doesNotMatch(html, /Median views|Top Reel|Lifetime views grouped|Latest reading|Estimated conversion uses|Baseline uses|Superwall through|6 h and 24 h show|Only confirmed trials/);
});

test("Reel Radar rounds install counts only after calculating platform and overall rates", () => {
  assert.equal(formatRate(0.033), "0.33‰");
  assert.equal(formatRate(0.0007), "<0.01‰");
  assert.equal(formatRate(0), "0.00‰");
  assert.equal(formatRate(), "—");
  assert.equal(formatInstalls(), "—");
  assert.equal(formatInstalls(0.04), "0");
  assert.equal(formatInstalls(1234.5), "1,235");
  const score = {
    views: 10000, minutes: 60, unknown: 0,
    ios: 3, expectedIos: 1.7, android: 4, expectedAndroid: 1.8,
  };
  const html = renderToStaticMarkup(createElement(ConversionDetail, { score }));
  assert.match(html, /All platforms · 0\.35‰<\/b> · 4 estimated installs/);
  assert.match(html, /iOS · 0\.13‰ · 1 estimated installs/);
  assert.match(html, /Android · 0\.22‰ · 2 estimated installs/);
});
