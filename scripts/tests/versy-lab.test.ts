import test from "node:test";
import { NextRequest } from "next/server";
import { loadTestModule } from "./helpers/load-test-module";
import assert from "node:assert/strict";
import { checkLaunched, labDefinitions, labRuns, nativeRuns, validateLab, type LabRun } from "../../lib/versy-lab";
import * as readiness from "../../lib/versy-lab-readiness";
import { labSql, parseLabRows } from "../../lib/versy-lab-report";
import { VERSY_RELEASE_EXPERIMENTS } from "../../lib/versy-release-experiments";
import { versionCohortConversionsWithDay8 } from "../../lib/version-cohort-conversions";
import { observedExperimentTraffic } from "../../lib/experiment-run";
import { overlaps } from "../../lib/versy-lab-overlap";
import { launchAge, monday, phase, series } from "../../lib/product-pulse";

const emptyWeek = {paid:0,d7:0,activeUsers:0,activeDays:0,activeVariance:0,sessions:0,d8:0,returnedD7:0,readingUsers:0,readingDays:0};

test("the register preserves the allocations in the historical iOS reports", () => {
  for (const {id, variants} of VERSY_RELEASE_EXPERIMENTS) {
    const run = nativeRuns.find(r => r.platform === "ios" && r.id === id);
    assert.deepEqual(run?.variants, Object.fromEntries(variants.map(v => [v.id, v.allocation])));
  }
  assert.equal(new Set(labRuns.map(run => run.platform + run.id)).size, labRuns.length);
});

test("reject ambiguous identifiers, invalid allocations and impossible histories", () => {
  const d = labDefinitions[0];
  assert.throws(() => validateLab([d,d]));
  assert.throws(() => validateLab([{...d, id: "versy_q'1_v1"}]));
  assert.throws(() => validateLab([{...d, field: "route"}]));
  assert.throws(() => validateLab([{...d, variants: {control: 40, other: 59}}]));
  assert.throws(() => validateLab([{...d, ios: {...d.ios, ready: "2026-02-30"}}]));
  assert.throws(() => validateLab([{...d, ios: {...d.ios, launched: "2025-03-01"}}]));
  assert.throws(() => validateLab([{...d, ios: {...d.ios, analyzed: "2026-12-10", decision: undefined}}]));
  assert.throws(() => validateLab([{...d, ios: {...d.ios, fallback: "unknown"}}]));
  assert.throws(() => validateLab([{...d, android: undefined, ios: undefined}]));
});

test("the Home layout decision keeps the original iOS cohort in Analyzed", () => {
  const run = nativeRuns.find(r => r.id === "versy_bottom_tabs_v1")!;
  assert.equal(run.platform, "ios");
  assert.deepEqual(run.variants, {bottom_tabs: 70, control: 30});
  assert.equal(phase(run, "2026-12-16"), "Shipped, gathering data");
  assert.equal(phase(run, "2026-12-17"), "Analyzed");
  assert.match(run.decision!, /Bottom tabs/);
  assert.match(labSql("ios", Date.now()), /versy_release_versy_bottom_tabs_v1/);
  assert.equal(readiness.assess(run, [], Date.now()).estimatedDaysRemaining, null);
});

test("each run leaves its previous card when its current state changes", () => {
  const run: LabRun = {...nativeRuns[0], designed: "2026-11-18", ready: "2026-11-23",
    developmentStarted: "2026-11-25", launched: "2026-11-30", review: "2026-12-10", analyzed: "2026-12-15"};
  for (const [today, label, expected] of [
    ["2026-11-22", "In design", []],
    ["2026-11-23", "Ready for dev", ["ready"]],
    ["2026-11-25", "In development", []],
    ["2026-12-02", "Shipped, gathering data", ["launched"]],
    ["2026-12-10", "To analyze", []],
    ["2026-12-15", "Analyzed", ["analyzed"]],
  ] as const) {
    assert.equal(phase(run, today), label);
    const cards = (["ready", "launched", "analyzed"] as const).filter(key => {
      const card = series([run], key, "2026-11-18", today, "Day");
      assert.equal(card.total, card.members.length);
      assert.equal(card.total, card.bars.reduce((sum, b) => sum + b.count, 0));
      return card.total > 0;
    });
    assert.deepEqual(cards, expected);
  }
  assert.equal(monday("2027-01-03"), "2026-12-28");
});

test("a same-day launch leaves the waiting queue, independently for each platform", () => {
  const ios = {...nativeRuns[0], ready: "2026-11-30", launched: "2026-11-30"};
  const android: LabRun = {...ios, platform: "android", launched: undefined};
  const runs = [ios, android];
  const waiting = series(runs, "ready", "2026-11-23", "2026-12-15", "Week");
  assert.deepEqual(waiting.members, [android]);
  assert.deepEqual(waiting.bars.map(b => b.count), [0,1,0,0]);
  assert.equal(waiting.peak.date, "2026-11-30");
  assert.deepEqual(series(runs, "launched", "2026-11-23", "2026-12-15", "Week").members, [ios]);
  const later = series(runs, "ready", "2026-12-14", "2026-12-15", "Day");
  assert.deepEqual(later.members, [android]);
  assert.equal(later.peak.count, 0);
});

test("development requires a ready date and cannot begin after launch", () => {
  const d = labDefinitions[0];
  const withDates = (dates: Partial<LabRun>) => [{...d, ios: {...d.ios!, ...dates}}];
  assert.throws(() => validateLab(withDates({ready: undefined, launched: undefined, developmentStarted: "2026-12-06"})));
  assert.throws(() => validateLab(withDates({developmentStarted: "2026-12-08"})));
  assert.doesNotThrow(() => validateLab(withDates({developmentStarted: "2026-12-06"})));
});

test("private Superwall aggregates isolate platforms, validate variants and keep missing counts distinct", () => {
  const sql = labSql("android", Date.now());
  assert.match(sql, /applicationId = 58115/);
  assert.match(sql, /integration = 'google_play'/);
  assert.doesNotMatch(sql, /51393|versy_bottom_tabs_v1/);
  assert.match(sql, /isSandbox = 0 AND isDeleted = 0/);
  assert.match(sql, /t.1 >= enrolled AND t.1 < enrolled \+ 86400000/);
  assert.match(sql, /t >= enrolled \+ 86400000 AND t < enrolled \+ 172800000/);
  assert.match(sql, /t.1 BETWEEN enrolled AND enrolled \+ 691200000/);
  assert.match(sql, /isRefund = 1, -abs/);
  assert.match(sql, /if\(trial, 0\./);
  const row = {...emptyWeek,experiment:"versy_bottom_tabs_v1", variant:"control", users:"10", firstAt:1, paidToDate:0,refundedUsers:0,earlyUsers:7, direct:1, trials:5, d1:5, retained:0};
  assert.equal(parseLabRows([row],"ios")[0].successes,0);
  assert.throws(() => parseLabRows([row],"android"));
  assert.throws(() => parseLabRows([{...row, retained:null}],"ios"));
  assert.throws(() => parseLabRows([{...row, variant:"alien"}],"ios"));
});

test("launch locks protect stored arms and bucket order while allowing lifecycle edits", () => {
  const d = labDefinitions[0];
  const before = [d];
  assert.throws(() => checkLaunched(before, []));
  assert.throws(() => checkLaunched(before, [{...d, variants:{control:30, bottom_tabs:70}}]));
  assert.throws(() => checkLaunched(before, [{...d, field:"changed"}]));
  assert.doesNotThrow(() => checkLaunched(before, [{...d, ios:{...d.ios!,review:"2026-12-19"}}]));
});

test("only the owner can load a platform's aggregate results", async () => {
  let queries = 0;
  let owner = false;
  const loader = loadTestModule<typeof import("../../lib/versy-lab-loader")>("lib/versy-lab-loader.ts", {
    "server-only": {},
    "@/lib/analytics-snapshot": {analyticsSnapshot: (_: string, load: () => Promise<unknown>, opts: {maxAgeMs: number}) => { assert.equal(opts.maxAgeMs, 0); return load(); }},
    "@/lib/versy-lab": {labRuns},
    "@/lib/versy-lab-snapshots": {labKey: () => "test"},
    "@/lib/product-pulse": {labMaxAge: 300_000},
    "@/lib/versy-lab-overlap": { overlaps },
    "@/lib/versy-lab-readiness": readiness,
    "@/lib/versy-lab-report": {labSql, parseLabRows},
    "@/lib/mobile-app-analytics": {querySuperwall: async () => { queries++; return []; }},
  }, {SUPERWALL_VERSY_API_KEY:"fake"});
  const {GET} = loadTestModule<{GET: (request: NextRequest) => Promise<Response>}>("app/api/analytics/versy-lab/route.ts", {
    "@/lib/analytics-session": {getPulseViewer: async () => ({canManage: owner})},
    "@/lib/versy-lab-loader": loader,
    "@/lib/versy-lab-snapshots": {displayLabReport: (report: unknown) => report},
  }, {SUPERWALL_VERSY_API_KEY:"fake"});
  const get = (platform: string) => GET(new NextRequest("https://example.com/api/analytics/versy-lab?platform=" + platform));
  assert.equal((await get("ios")).status,401);
  owner = true;
  assert.equal((await get("unknown")).status,400);
  assert.equal(queries,0);
  const response = await get("android");
  assert.equal(response.headers.get("Cache-Control"),"private, no-store");
  assert.equal((await response.json()).status,"ready");
  assert.equal(queries,1);
});

test("fixed plans are required and locked, and drafts can omit them", () => {
  const d = labDefinitions[0], ios = d.ios!;
  assert.throws(() => validateLab([{...d,ios:{...ios,plan:undefined}}]));
  assert.throws(() => validateLab([{...d,ios:{...ios,plan:{...ios.plan,control:"unknown"}}}]));
  assert.throws(() => validateLab([{...d,ios:{...ios,plan:{...ios.plan,baseline:6.5}}}]));
  assert.throws(() => validateLab([{...d,ios:{...ios,plan:{...ios.plan,variance:undefined}}}]));
  assert.throws(() => checkLaunched([d],[{...d,ios:{...ios,plan:{...ios.plan!,relativeMde:.3}}}]));
  assert.doesNotThrow(() => validateLab([{...d,ios:{name:ios.name,designed:"2026-12-15"}}]));
  assert.equal(launchAge("2026-11-30","2026-12-16"),"16d ago");
  assert.equal(launchAge("2026-12-16","2026-12-16"),"0d ago");
  assert.equal(launchAge(undefined,"2026-12-16"),"—");
});

test("sample sizes match independent two-sided power calculations", () => {
  const run = nativeRuns.find(r=>r.goal==="Widget opt-in")!;
  const sizes = (baseline:number, variants:Record<string,number>) => readiness.sampleTargets({...run, decisionType:"monetization",
    variants,plan:{...run.plan!,control:"control",relativeMde:.30,baseline}});
  assert.deepEqual(sizes(237/584, {control:30,bottom_tabs:70}),{control:188,bottom_tabs:438});
  assert.deepEqual(sizes(300/1354, {control:50,hard:50}),{control:674,hard:674});
  assert.deepEqual(sizes(107/625, {control:25,b:25,c:25,d:25}),{control:1254,b:1254,c:1254,d:1254});
  assert.ok(Math.abs(readiness.twoSidedRateP(1138,181,1131,211)-.08307424)<1e-6);
  assert.ok(Math.abs(readiness.meanContrast([{n:100,variance:4},{n:100,variance:4}],.5)-.078638)<.0001);
});

test("extra traffic cannot fill another arm and live results cannot move the target", () => {
  const run = nativeRuns[0], experiment = run.id;
  const control = {experiment, variant:"control", firstAt:Date.parse("2026-12-07"), users:100, eligible:100, successes:0, proceeds:null,variance:null};
  const other = {...control,variant:"bottom_tabs",users:100000,eligible:100000,successes:40000};
  const a = readiness.assess(run,[control,other],Date.now());
  const b = readiness.assess(run,[{...control,successes:19}],Date.now());
  assert.equal(a.required,b.required);
  assert.equal(a.remaining,a.targets.control-100);
  assert.ok(a.progress! < 1);
  assert.equal(a.comparisons.length,0);
  assert.match(a.hold!,/traffic split/);
  assert.equal(b.credited,100);
});

test("sample completion is separate from adjusted significance, maturity and seven days", () => {
  const run = nativeRuns.find(r=>r.goal==="Widget opt-in")!;
  const targets = readiness.sampleTargets(run);
  const firstAt = Date.parse("2026-12-07");
  const rows = Object.entries(targets).map(([variant,n])=>({experiment:run.id,variant,users:n,firstAt,
    eligible:n,successes:Math.round(n*(variant===run.plan!.control?.2:.3)),proceeds:null,variance:null}));
  const early = readiness.assess(run,rows,firstAt+7*86400000-1);
  assert.equal(early.waitingForWeek,true);
  assert.equal(early.progress,1);
  assert.equal(early.comparisons.length,0);
  const done = readiness.assess(run,rows,firstAt+7*86400000);
  assert.equal(done.waitingForWeek,false);
  assert.equal(done.hold,null);
  assert.equal(readiness.assess(run,[],firstAt).waitingForWeek,false);
  assert.ok(done.comparisons[0].adjustedP<.05);
  const same = readiness.assess(run,rows.map(r=>({...r,successes:Math.round(r.eligible*.2)})),firstAt+7*86400000);
  assert.ok(same.comparisons[0].adjustedP>.95);
});

test("D8 net proceeds exclude immature direct purchases and trial starts from the sample", () => {
  const run = nativeRuns.find(r=>r.goal==="APPU" && r.platform==="ios")!;
  const row = {experiment:run.id,variant:run.plan!.control,firstAt:1,users:105,paidToDate:8,refundedUsers:2,earlyUsers:90,trials:25,direct:6,
    d8:20,paid:3,missing:0,proceeds:44,variance:30};
  const [arm] = parseLabRows([row],"ios");
  assert.equal(arm.eligible,20);
  assert.equal(arm.successes,3);
  assert.deepEqual(arm.refunds,{paid:8,refunded:2});
  assert.throws(()=>parseLabRows([{...row,refundedUsers:9}],"ios"));
  assert.equal(arm.proceeds,44);
  assert.equal(readiness.assess(run,[arm],Date.now()).observed,20);
  assert.equal(parseLabRows([{...row,missing:1}],"ios")[0].proceeds,null);
  assert.throws(()=>parseLabRows([{...row,paid:21}],"ios"));
  assert.match(labSql("ios",Date.now(),true),/onboarding_experiment_id/);
  assert.match(labSql("android",Date.now(),true),/key = 'onboarding_experiment'/);
});

test("overlap uses shared assignments, merges paths and measures interaction against controls", () => {
  const runs=labRuns.filter(r=>r.platform==="ios");
  const journey=runs.find(r=>r.report==="journey")!, test=runs.find(r=>r.field==="paywall_access")!;
  const raw = ["bible_widget","verso"].flatMap(variant => ["soft","hard"].map(v=>({
    experiment:journey.id,variant,path:[test.id+"="+v],users:100,paidToDate:0,refundedUsers:0,earlyUsers:100,direct:10,trials:15,
    d1:90,retained:18,d8:80,paid:20,firstAt:1,missing:0,proceeds:variant==="verso"&&v==="hard"?400:80,variance:2
  })));
  const [pair] = overlaps([...raw,raw[0],{...raw[0],path:[]}],runs);
  assert.equal(pair.users,500);
  assert.equal(pair.confidenceLevel,.95);
  assert.equal(pair.signal,true);
  assert.equal(overlaps(raw,[journey,{...test,decisionType:"exploratory"}])[0].confidenceLevel,.90);
  assert.equal(pair.cells.length,4);
  assert.equal(pair.cells[0].mature,160);
  assert.equal(pair.contrasts[0].difference,4);
  assert.ok(pair.contrasts[0].adjustedP<.05);
  assert.equal(overlaps(raw.slice(1),runs)[0].contrasts.length,0);
  assert.throws(()=>overlaps([{...raw[0],path:[test.id+"=soft",test.id+"=hard"]}],runs));
});

test("D8 measures per-user net payments including zeroes, paid trials and refunds", () => {
  const day = 86400000, start = Date.parse("2026-11-01");
  const installs = ["direct","trial","free","late","recent"].map(appUserId =>
    ({appUserId,appVersion:"1.2.6",installedAt:start}));
  const purchase = (id:string) => ({appUserId:id, originalTransactionId:id, transactionId:id,
    name:"initial_purchase",periodType:"normal",netProceeds:5,isRefund:false,isTrialConversion:false,
    eventTs:start+1000,attributionTs:start+1000,expiresAt:0});
  const events = [
    purchase("direct"), {...purchase("direct"),isRefund:true,netProceeds:-2,eventTs:start+day},
    {...purchase("trial"),periodType:"trial",netProceeds:99,expiresAt:start+7*day+1000},
    {...purchase("trial"),name:"renewal",transactionId:"paid",isTrialConversion:true,netProceeds:9,eventTs:start+7*day+1000},
    {...purchase("late"),eventTs:start+8*day+1},
    {...purchase("recent"),eventTs:start+day+1},
  ];
  const asOf = start+9*day-1;
  const report = versionCohortConversionsWithDay8(installs,events,new Map(),start,asOf,asOf,new Map([["recent",start+day]]));
  const result = [...report.values()][0].global;
  assert.deepEqual(result.day8,{users:4,proceeds:12});
  assert.equal(result.day8Paid,2);
  assert.equal(result.day8Variance,18); // Sample variance of [3, 9, 0, 0].
});

test("require and lock a decision type separately from the metric", () => {
  const d=labDefinitions[0];
  assert.throws(()=>validateLab([{...d,decisionType:undefined}]));
  assert.throws(()=>validateLab([{...d,decisionType:"unknown"}]));
  assert.throws(()=>checkLaunched([d],[{...d,decisionType:"monetization"}]));
  assert.equal(readiness.confidenceFor({decisionType:"exploratory"},{decisionType:"pricing"}),.95);
  assert.equal(readiness.confidenceFor({decisionType:"monetization"},{decisionType:"exploratory"}),.95);
});

test("revised goal lifts and decision types set both arm quotas and confidence", () => {
  for (const run of labRuns.filter(r=>r.plan?.retrospective && !r.analyzed)) {
    const stats=readiness.assess(run,[],Date.now());
    assert.equal(stats.minimumDetectableEffect, { APPU:.35, Retention:.175, "Widget opt-in":.25 }[run.goal]);
    assert.equal(stats.confidenceLevel,run.report==="journey" || run.goal!=="APPU" ? .90 : .95);
    assert.equal(stats.power,.80);
  }
  const total = (run:LabRun) => readiness.assess(run,[],Date.now()).required;
  const ios = labRuns.filter(r=>r.platform==="ios"&&!r.analyzed);
  assert.equal(total(labRuns.find(r=>r.id==="versy_bottom_tabs_v1")!),407);
  assert.equal(total(ios.find(r=>r.goal==="Widget opt-in")!),1112);
  assert.equal(total(ios.find(r=>r.report==="journey")!),10377);
  assert.equal(total(ios.find(r=>r.report==="pricing")!),6918);
  assert.equal(total(ios.find(r=>r.field==="paywall_presentation")!),18456);
  const android = labRuns.find(r=>r.platform==="android" && r.report==="pricing" && r.id.includes("4999"))!;
  assert.equal(total(android),28971);
  assert.equal(total({...android, plan:{...android.plan!, retrospective:false, relativeMde:.10}}),354870);
  assert.equal(labRuns.find(r=>r.analyzed && r.report==="pricing")?.plan?.relativeMde,.10);
});

test("apply each decision threshold after correcting for multiple comparisons", () => {
  const run=labRuns.find(r=>r.report==="journey" && r.platform==="ios")!;
  const rows=Object.keys(run.variants).map((variant,i)=>({
    experiment:run.id, variant, firstAt:Date.parse("2026-12-01"), eligible:5000, users:5000,
    successes:200, proceeds: i===1 ? 6025 : 5000, variance:25
  }));
  const compare=(decisionType:LabRun["decisionType"]) =>
    readiness.assess({...run,decisionType},rows,Date.parse("2026-12-16")).comparisons[0];
  const exploratory=compare("exploratory");
  assert.ok(exploratory.adjustedP>.05 && exploratory.adjustedP<.10);
  assert.ok(exploratory.significant);
  for (const type of ["pricing","monetization"] as const) {
    assert.equal(compare(type).adjustedP,exploratory.adjustedP);
    assert.equal(compare(type).significant,false);
  }
  assert.equal(readiness.meetsThreshold(.10,.90),false);
  assert.equal(readiness.meetsThreshold(.05,.95),false);
});

test("traffic forecast uses the slowest arm and counts pending enrollments once", () => {
  const run = labRuns.find(r=>r.platform==="ios" && r.field==="paywall_access")!;
  const day = 86400000, asOf = Date.parse("2026-12-16");
  const arms = Object.entries(readiness.sampleTargets(run)).map(([variant,n],i)=>({
    experiment:run.id, variant, firstAt:asOf-30*day, eligible:n-100, users:n-30,
    recent:[5,10,15,20,25,30,35].map(x=>x*(i+1)), successes:40, proceeds:1000, variance:20
  }));
  const result = readiness.assess(run,arms,asOf);
  assert.equal(result.dailyExposures,15);
  assert.equal(result.estimatedDaysRemaining,14); // 30 more at 5/day plus eight full days
  assert.equal(result.estimatedCompletionAt,new Date(asOf+14*day).toISOString());
  assert.equal(result.remaining,200);
  assert.equal(readiness.assess(run,[arms[0]],asOf).estimatedDaysRemaining,null);
  assert.equal(readiness.assess(run,arms.map(a=>({...a,recent:Array(7).fill(0)})),asOf).estimatedDaysRemaining,null);
  assert.equal(readiness.assess({...run,analyzed:"2026-12-16"},arms,asOf).estimatedDaysRemaining,null);
  const waiting = arms.map(a=>({...a,users:a.users+50, eligible:a.eligible+30}));
  assert.equal(readiness.assess(run,waiting,asOf).estimatedDaysRemaining,6); // slowest target crossed two days ago
  assert.equal(readiness.assess(run,waiting.map(a=>({...a,eligible:a.users})),asOf).estimatedDaysRemaining,0);
});

test("rolling exposure windows handle exact day boundaries, short histories and minimum review time", () => {
  const day=86400000, asOf=Date.parse("2026-12-16");
  const history=observedExperimentTraffic([asOf-7*day,asOf-2*day,asOf-day,asOf-1,asOf+1],asOf);
  assert.deepEqual(history?.recent,[1,2,3,3,3,3,3]);
  const run = {...labRuns.find(r=>r.goal==="Retention")!, analyzed: undefined, decision: undefined};
  const arms = Object.entries(readiness.sampleTargets(run)).map(([variant,n])=>({
    experiment:run.id, variant, firstAt:asOf-4*day, eligible:0, users:n,
    recent:[0,0,0,n,n,n,n], successes:0, proceeds:null, variance:null
  }));
  const stats=readiness.assess(run,arms,asOf);
  assert.equal(stats.waitingForWeek,false);
  assert.equal(stats.estimatedDaysRemaining,4);
  assert.equal(stats.trafficDays,4);
  assert.equal(stats.dailyExposures,stats.required!/4);
  assert.equal(readiness.assess(run,arms,asOf-3.5*day).estimatedDaysRemaining,null);
  assert.match(labSql("ios",asOf),/AS recent/);
  const row = {...emptyWeek,experiment:run.id,variant:run.plan!.control,users:50,firstAt:asOf-day,paidToDate:0,refundedUsers:0,earlyUsers:0,trials:0,direct:0,d1:0,retained:0};
  assert.throws(()=>parseLabRows([{...row,recent:[1,3,2,4,5,6,7]}],"ios"));
  assert.deepEqual(parseLabRows([{...row,recent:["1","2","3","4","5","6","7"]}],"ios")[0].recent,[1,2,3,4,5,6,7]);
});

test("weekly active days drive the retention mean and uncertainty independently of D1, D7 and reading", () => {
  const run = labRuns.find(r=>r.goal==="Retention")!;
  const day = 86400000, firstAt = Date.parse("2026-12-07");
  const raw = Object.entries(readiness.sampleTargets(run)).map(([variant,n])=>({
    experiment:run.id,variant,users:n,firstAt,paid:0,paidToDate:0,refundedUsers:0,earlyUsers:n,trials:0,direct:0,
    d1:n,retained:variant==="control"?n:0,d7:n,activeUsers:n-1,
    activeDays:n*(variant==="control"?2:3),sessions:5*n,activeVariance:4,
    d8:0,returnedD7:0,readingUsers:0,readingDays:0
  }));
  const rows = parseLabRows(raw,"ios");
  assert.equal(rows[0].variance,4);
  const stats=readiness.assess(run,rows,firstAt+7*day);
  assert.equal(stats.waitingForWeek,false);
  assert.equal(stats.hold,null);
  assert.equal(stats.comparisons[0].difference,1);
  assert.equal(stats.comparisons[0].significant,true);
  const differentReturns = parseLabRows(raw.map(r=>({...r,retained:3,d8:100,returnedD7:99,readingUsers:50,readingDays:130})),"ios");
  assert.deepEqual(readiness.assess(run,differentReturns,firstAt+8*day).comparisons,stats.comparisons);
  const early=readiness.assess(run,parseLabRows(raw.map(r=>({...r,...emptyWeek})),"ios"),firstAt+2*day);
  assert.equal(early.waitingForWeek,false);
  assert.equal(early.progress,0);
  assert.equal(early.comparisons.length,0);
  assert.throws(()=>parseLabRows([{...raw[0],returnedD7:1}],"ios"));
  assert.throws(()=>parseLabRows([{...raw[0],readingUsers:1,readingDays:8}],"ios"));
  assert.throws(()=>parseLabRows([{...raw[0],activeDays:raw[0].d7*7+1}],"ios"));
  const sql=labSql("ios",firstAt+8*day);
  assert.match(sql,/t >= enrolled AND t < enrolled \+ 604800000/);
  assert.match(sql,/arrayDistinct.*intDiv.*weekSessions/);
  assert.match(sql,/t >= enrolled \+ 604800000 AND t < enrolled \+ 691200000/);
  assert.match(sql,/varSampStableIf\(activeCount, weekComplete\)/);
  assert.match(sql,/readingComplete/);
});
