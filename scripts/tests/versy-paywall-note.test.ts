import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import VersyPaywallNotePanel from "../../components/analytics/VersyPaywallNotePanel";
import { buildVersyNoteReport, parseVersyNoteAssignment, versyNoteExperiment, VERSY_NOTE_ATTRIBUTE, VERSY_NOTE_EXPERIMENT, VERSY_NOTE_FLOWS, type VersyNoteAssignment } from "../../lib/versy-paywall-note";
import { appExperimentMap } from "../../lib/app-experiment-map";
import { buildAppCountryComparisons } from "../../lib/app-country-comparisons";
import { buildVersyPaywallComparison, VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE } from "../../lib/versy-paywall-comparison";

const day = 86_400_000, start = Date.parse("2026-10-26T00:00:00Z"), end = start + 7 * day, asOf = start + 20 * day;
const install = (appUserId: string, installedAt = start, country = "US") => ({ appUserId, installedAt, appVersion: "1.2.9", country });
const record = (extra: Partial<VersyNoteAssignment> = {}): VersyNoteAssignment => ({ schema: 1, experiment: VERSY_NOTE_EXPERIMENT,
  allocation: "50_50", variant: "note", flow: "bible_widget", language: "en", assignedAt: start + 1000, environment: "production", randomized: true, access: "hard", yearlyProduct: "yearly", ...extra });
const attrs = (extra: Partial<VersyNoteAssignment> = {}, environment = "production") => ({ versy_tracking_environment: environment, [VERSY_NOTE_ATTRIBUTE]: JSON.stringify(record({ ...extra, environment } as Partial<VersyNoteAssignment>)) });
type Event = Parameters<typeof buildAppCountryComparisons>[0]["events"][number];
const event = (appUserId: string, extra: Partial<Event> = {}): Event => ({ appUserId, originalTransactionId: appUserId,
  transactionId: appUserId, name: "initial_purchase", periodType: "normal", netProceeds: 12, isRefund: false, isTrialConversion: false,
  eventTs: start + day, attributionTs: start + day, expiresAt: 0, ...extra });
const historicalAttrs = (flow: typeof VERSY_NOTE_FLOWS[number]["key"]) => ({
  versy_tracking_environment: "production", onboarding_experiment_id: flow === "scroll_the_bible_animations" || flow === "scroll_the_bible_videos" ? "scroll_the_bible_v2" : "scroll_the_bible_v1", onboarding_variant: flow,
  onboarding_paywall_experiment_id: "versy_yearly_paywalls_v1", onboarding_paywall_access_variant: "hard",
  yearly_price_assigned_at: String(start + 15 * day),
  [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE]: JSON.stringify({ schema: 1, environment: "production",
    experiment: "versy_onboarding_outcomes_v1", experimentName: "Onboarding outcomes", variant: flow,
    variantName: flow, paywall: flow, language: "en", assignedAt: start, randomized: false, variantCount: 3,
    expectedProduct: "yearly.trial3" }),
});

test("old versus new note compares actual first views, retains nonbuyers and excludes earlier subscriptions", () => {
  const attributes = new Map([
    ["old", attrs({ viewedAt: start + 2000, allocation: "20_80" })],
    ["new", attrs({ viewedAt: start + 2 * day, noteRevision: "founder_photo_v2" })],
    ["new-free", attrs({ viewedAt: start + 2000, noteRevision: "founder_photo_v2" })],
    ["unseen", attrs({})], ["control", attrs({ variant: "control" })],
    ["unknown", attrs({ viewedAt: start + 2000, noteRevision: "future-image" })],
    ["sandbox", attrs({ viewedAt: start + 2000 }, "sandbox")],
  ]);
  const installs = [...attributes.keys()].map((id) => ({ ...install(id, start, "ES"), appVersion: "1.3.6" }));
  const events = [event("old"), event("new"),
    event("new", { name: "renewal", transactionId: "old-renewal", eventTs: start + 3 * day }),
    event("new", { originalTransactionId: "new-chain", transactionId: "new", eventTs: start + 4 * day, netProceeds: 20 }),
    event("", { originalTransactionId: "new-chain", transactionId: "refund", name: "cancellation", isRefund: true, eventTs: start + 5 * day, netProceeds: -5 }),
  ];
  const report = buildVersyNoteReport(installs, events, attributes, start, end, asOf);
  assert.deepEqual(report.imageVersions.rows.map((row) => row.installs), [1, 2]);
  assert.deepEqual(report.imageVersions.rows.map((row) => row.conversions!.global.proceeds), [12, 15]);
  assert.equal(report.imageVersions.rows[1].conversions!.global.refunds, 1);
  assert.equal(report.imageVersions.warnings.length, 1);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report }));
  assert.equal((html.match(/data-slot="card"/g) ?? []).length, 2);
  const block = html.slice(html.indexOf("Old note vs new note"));
  assert.match(block, /Note viewers only/);
  assert.match(block, /Old note/);
  assert.match(block, /New note/);
  assert.doesNotMatch(block, /Win %|APPU lift|readiness/);
  const country = buildAppCountryComparisons({ appId: "versy", installs, events, attributes,
    countries: [{ country: "ES", proceeds: 27 }], asOf, journey: null });
  assert.deepEqual(country.slices.ES.versyPaywallComparison!.noteExperiment!.imageVersions, report.imageVersions);
});

test("note image comparison waits for new exposures and filters by view date", () => {
  const attributes = new Map([["old", attrs({ viewedAt: start + 2000 })],
    ["new", attrs({ viewedAt: end + 1000, noteRevision: "founder_photo_v2" })]]);
  const report = buildVersyNoteReport([install("old"), install("new")], [], attributes, start, end, asOf);
  assert.deepEqual(report.imageVersions.rows.map((row) => row.installs), [1, 0]);
  assert.doesNotMatch(renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report })), /No new-note views recorded yet/);
});

test("flow totals pool historical no-note users with new controls while A/B results stay enrollment-only", () => {
  const attributes = new Map<string, Record<string, string>>();
  const installs: ReturnType<typeof install>[] = [];
  const events: Event[] = [];
  for (const { key: flow } of VERSY_NOTE_FLOWS) {
    for (const kind of ["historical-paid", "historical-free", "control", "note"] as const) {
      const id = `${flow}-${kind}`;
      const base = historicalAttrs(flow);
      attributes.set(id, kind.startsWith("historical") ? base
        : { ...base, ...attrs({ flow, access: "dismissible", variant: kind as "control" | "note" }) });
      installs.push(install(id, start, kind.startsWith("historical") ? "MX" : "US"));
      if (kind === "historical-free") continue;
      events.push(event(id));
      if (kind === "historical-paid") {
        const renewal = event("", { originalTransactionId: id, transactionId: `${id}-renewal`, name: "renewal", netProceeds: 6,
          eventTs: start + 8 * day });
        events.push(renewal, renewal,
          event("", { originalTransactionId: id, transactionId: `${id}-renewal`, name: "cancellation", isRefund: true,
            netProceeds: -2, eventTs: start + 10 * day }));
      }
    }
  }
  // Duplicate observations must not enroll the same historical install twice.
  installs.push(install("bible_widget-historical-paid", start + day));
  attributes.set("saved-note-other-id", { ...historicalAttrs("scroll_the_bible"),
    ...attrs({ flow: "scroll_the_bible", access: "dismissible" }),
    onboarding_experiment_id: "scroll_the_bible_all_countries_oct26_2026" });
  installs.push(install("saved-note-other-id"));
  attributes.set("older-version", historicalAttrs("bible_widget"));
  const comparison = buildVersyPaywallComparison([
    ...installs, { ...install("older-version"), appVersion: "1.2.5" },
  ], [...events, event("older-version", { netProceeds: 999 })], attributes, asOf);
  const report = comparison.noteExperiment!;
  for (const { key: flow } of VERSY_NOTE_FLOWS) {
    const without = report.flows.rows.find((r) => r.version === flow)!.conversions!.global;
    const withNote = report.flows.rows.find((r) => r.version === `${flow}_note`)!.conversions!.global;
    assert.deepEqual([without.installs, without.installPaid, without.proceeds, without.refunds], [3, 2, 28, 1]);
    assert.equal(without.proceeds / without.installs, 28 / 3);
    assert.deepEqual([withNote.installs, withNote.proceeds], [flow === "scroll_the_bible" ? 2 : 1, 12]);
  }
  assert.deepEqual(report.overall.rows.map((r) => [r.installs, r.conversions!.global.proceeds]), [[6, 72], [7, 72]]);
  for (const field of ["installs", "installPaid", "purchases", "refunds", "proceeds"] as const) {
    assert.equal(report.flows.rows.reduce((sum, r) => sum + r.conversions!.global[field], 0),
      comparison.rows.reduce((sum, r) => sum + r.conversions!.global[field], 0) + (field === "installs" ? 1 : 0));
  }
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, country: "FR" }));
  assert.match(html, /Installed on v1\.2\.6\+/);
  const flowTable = html.split("Team note A/B test")[0];
  const flowRows = (markup: string) => [...markup.split("Team note A/B test")[0].matchAll(/<tr class="([^"]+)"><th scope="row"[^>]*><button[^>]*aria-label="View screens for ([^"]+)"/g)]
    .map(([, classes, label]) => [label, classes.includes("analytics-hatched-row")]);
  const expectedRows = VERSY_NOTE_FLOWS.flatMap(({ label }) => {
    const retired = label.startsWith("Bible Scroll · ");
    return [[label, retired], [`${label} + note`, retired]];
  });
  assert.match(flowTable, /Hatched rows are retired/);
  for (const country of ["FR", "all", "ES", "DE"]) {
    const active = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, country }));
    assert.deepEqual(flowRows(active), expectedRows);
    assert.doesNotMatch(active.split("Team note A/B test")[1], /analytics-hatched-row|Historical results/);
  }
  const android = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, platform: "android", country: "FR" }));
  assert.doesNotMatch(android, /analytics-hatched-row|Hatched rows|Historical results/);
  assert.match(flowTable, />APPU lift<\/th>/);
  assert.match(flowTable, />Win %<\/th>/);
  assert.match(flowTable, /aria-label="Bible Widget: APPU baseline\./);
  assert.match(flowTable, /aria-label="Bible Widget \+ note: APPU lift \+28\.6%\./);
  assert.equal((flowTable.match(/viewBox="0 0 360 32"/g) ?? []).length, VERSY_NOTE_FLOWS.length * 2);
});

test("invalid saved note assignments cannot be relabelled as historical users", () => {
  const report = buildVersyPaywallComparison([install("invalid"), install("legacy")], [], new Map<string, Record<string, string>>([
    ["invalid", { ...historicalAttrs("bible_widget"), [VERSY_NOTE_ATTRIBUTE]: "{" }],
    ["legacy", historicalAttrs("bible_widget")],
  ]), asOf).noteExperiment!;
  assert.equal(report.flows.rows.find((r) => r.version === "bible_widget")!.installs, 1);
  assert.equal(report.flows.warnings.length, 1);
  assert.equal(report.overall.warnings.length, 1);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report }));
  assert.doesNotMatch(html, /invalid team-note assignments were excluded|Note seen:|Continued:|Reached paywall:|Preview reviews and note/);
  assert.deepEqual(report.overall.rows.map((r) => r.installs), [0, 0]);
});

test("French note assignments and their trials are counted in the France picker and French A/B slice", () => {
  const installs = [install("control", start, "FR"), install("note", start, "FR"), install("german", start, "DE")];
  const events = [{ ...event("note", { netProceeds: 0, expiresAt: start + 8 * day }), periodType: "trial", isTrialConversion: false }];
  const attributes = new Map([
    ["control", attrs({ language: "fr", variant: "control" })],
    ["note", attrs({ language: "fr", flow: "scroll_the_bible", access: "dismissible" })],
    ["german", attrs({ language: "de" })],
  ]);
  const report = buildAppCountryComparisons({ appId: "versy", installs, events, attributes,
    countries: [{ country: "FR", proceeds: 0 }, { country: "DE", proceeds: 0 }], asOf, journey: null });
  const flows = report.slices.FR.versyPaywallComparison!.noteExperiment!.flows;
  assert.deepEqual(flows.warnings, []);
  assert.equal(flows.rows.find((row) => row.version === "bible_widget")!.installs, 1);
  const note = flows.rows.find((row) => row.version === "scroll_the_bible_note")!.conversions!.global;
  assert.deepEqual([note.installs, note.trials], [1, 1]);
  assert.equal(flows.rows.find((row) => row.version === "bible_widget_note")!.installs, 0);
  const experiment = versyNoteExperiment({ installs, events, attributes, startMs: start, endMs: end }, asOf);
  assert.deepEqual(experiment.languageVariants?.fr.map((row) => [row.installs, row.trials]), [[1, 0], [1, 1]]);
});

test("the note test shows the France split alongside 50/50 outside France", () => {
  const definition = appExperimentMap("versy")?.tests.find((test) => test.id === VERSY_NOTE_EXPERIMENT);
  assert.match(definition?.scope ?? "", /50\/50 outside France/);
  assert.deepEqual(definition?.branches.map((branch) => [branch.id, branch.percent]), [["control", 100 / 3], ["note", 200 / 3]]);
  const report = versyNoteExperiment({ installs: [], events: [], attributes: new Map(), startMs: start, endMs: end }, asOf);
  assert.match(report.planningNote ?? "", /France uses the 2:1 test on all three Widget routes/);
  assert.equal(report.randomized, true);
  assert.deepEqual(report.variants.map((variant) => variant.key), ["control", "note"]);
});

test("France shows both new arms on all three routes without counting historical controls in the experiment", () => {
  const widgetFlows = ["bible_widget", "bible_widget_shorter", "bible_widget_learn"] as const;
  const attributes = new Map<string, Record<string, string>>(widgetFlows.flatMap((flow) => (["control", "note"] as const).map((variant) =>
    [`${flow}-${variant}`, attrs({ variant, flow, allocation: "1_2" })] as const)));
  attributes.set("historical-control", attrs({ variant: "control" }));
  const installs = [...attributes.keys()].map((id) => install(id, start, "FR"));
  const { slices } = buildAppCountryComparisons({ appId: "versy", installs, attributes, events: [event("bible_widget_learn-note")],
    asOf, countries: [{ country: "FR", proceeds: 12 }], journey: null });
  const report = slices.FR.versyPaywallComparison!.noteExperiment!;
  assert.deepEqual(report.france?.rows.map((row) => [row.installs, row.conversions!.global.proceeds]), [[3, 0], [3, 12]]);
  assert.deepEqual(report.overall.rows.map((row) => row.installs), [1, 0]);
  for (const flow of widgetFlows) {
    assert.equal(report.flows.rows.find((row) => row.version === `${flow}_note`)?.installs, 1);
  }
  assert.equal(parseVersyNoteAssignment(attrs({ allocation: "1_2", flow: "scroll_the_bible" }), asOf), null);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, country: "FR" }));
  const testTable = html.split("Team note A/B test")[1].split("Old note vs new note")[0];
  assert.match(testTable, /Reviews → paywall · 1\/3/);
  assert.match(testTable, /Reviews → note → paywall · 2\/3/);
  assert.doesNotMatch(testTable, /analytics-hatched-row|paywall · 50%/);
});

test("strict production records reject missing, corrupt, future and impossible milestones", () => {
  assert.equal(parseVersyNoteAssignment(undefined, asOf), null);
  assert.equal(parseVersyNoteAssignment({ versy_tracking_environment: "production" }, asOf), null);
  assert.equal(parseVersyNoteAssignment(attrs({}, "sandbox"), asOf), null);
  for (const patch of [{ schema: 2 }, { allocation: "40_60" }, { flow: "unknown" }, { language: "unknown" }, { assignedAt: asOf + 1 },
    { continuedAt: start + 2000 }, { paywallViewedAt: start + 3000 },
    { viewedAt: start + 3000, continuedAt: start + 2000 }, { variant: "control", viewedAt: start + 2000 }]) {
    assert.equal(parseVersyNoteAssignment({ ...attrs(), [VERSY_NOTE_ATTRIBUTE]: JSON.stringify({ ...record(), ...patch }) }, asOf), null);
  }
  assert.deepEqual(parseVersyNoteAssignment({ ...attrs(), [VERSY_NOTE_ATTRIBUTE]: JSON.stringify(JSON.stringify(record())) }, asOf), record());
});

test("earlier 20/80 assignments retain their flow and revenue without entering the new 50/50 comparison", () => {
  const attributes = new Map<string, Record<string, string>>();
  const installs: ReturnType<typeof install>[] = [];
  const events: Event[] = [];
  for (const { key: flow } of VERSY_NOTE_FLOWS) {
    for (const allocation of ["20_80", "50_50"] as const) {
      for (const variant of ["control", "note"] as const) {
        const id = `${flow}-${allocation}-${variant}`;
        const value = attrs({ flow, access: "dismissible", allocation, variant });
        assert.equal(parseVersyNoteAssignment(value, asOf)?.allocation, allocation);
        attributes.set(id, { ...historicalAttrs(flow), ...value });
        installs.push(install(id));
        events.push(event(id));
      }
    }
  }
  const report = buildVersyPaywallComparison(installs, events, attributes, asOf).noteExperiment!;
  assert.deepEqual(report.flows.rows.map((row) => [row.installs, row.conversions!.global.proceeds]), Array(VERSY_NOTE_FLOWS.length * 2).fill([2, 24]));
  assert.deepEqual(report.overall.rows.map((row) => [row.installs, row.conversions!.global.proceeds]), [[6, 72], [6, 72]]);
  assert.deepEqual(report.overall.warnings, []);
  const experiment = versyNoteExperiment({ installs, events, attributes, startMs: start, endMs: end }, asOf);
  assert.deepEqual(experiment.variants.map((row) => [row.users, row.proceeds]), [[6, 72], [6, 72]]);
});

test("all assigned nonpayers, including note dropouts, stay in their frozen flow", () => {
  const attributes = new Map(VERSY_NOTE_FLOWS.flatMap(({ key }) => [
    [key, attrs({ flow: key, access: "dismissible", variant: "control" })], [`${key}_note`, attrs({ flow: key, access: "dismissible", viewedAt: start + 2000 })],
  ] as [string, Record<string, string>][]));
  attributes.set("legacy", { versy_tracking_environment: "production", onboarding_offer_variant: "current" });
  const report = buildVersyNoteReport([...attributes.keys()].map((id) => install(id)), [], attributes, start, end, asOf);
  assert.deepEqual(report.overall.rows.map((r) => r.installs), [6, 6]);
  assert.deepEqual(report.flows.rows.map((r) => r.installs), Array(VERSY_NOTE_FLOWS.length * 2).fill(1));
  assert.deepEqual(report.reached.note, { note: 6, continued: 0, paywall: 0 });
  assert.equal(report.overall.rows[1].conversions!.global.proceeds, 0);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report }));
  assert.doesNotMatch(html, /<details|<summary|Compare within each onboarding flow/);
  assert.match(html, /Paywall flows · note variants/);
  for (const { label } of VERSY_NOTE_FLOWS) {
    assert.ok(html.includes(`View screens for ${label}"`));
    assert.ok(html.includes(`View screens for ${label} + note"`));
  }
});

test("trial starts, paid renewals and refunds follow the assignment without duplicating people or money", () => {
  const attributes = new Map([["trial", attrs()], ["dropout", attrs()], ["control", attrs({ variant: "control" })]]);
  const renewal = event("", { originalTransactionId: "trial", transactionId: "converted", name: "renewal", eventTs: start + 8 * day });
  const report = buildVersyNoteReport([install("trial"), install("dropout"), install("control"), install("trial", start + day)], [
    event("trial", { periodType: "trial", netProceeds: 0, expiresAt: start + 8 * day }), renewal, renewal,
    event("", { originalTransactionId: "trial", transactionId: "converted", name: "cancellation", isRefund: true, netProceeds: -2, eventTs: start + 10 * day }),
    event("control"),
  ], attributes, start, end, asOf);
  const treatment = report.overall.rows[1].conversions!.global;
  assert.equal(treatment.installs, 2);
  assert.equal(treatment.trials, 1);
  assert.equal(treatment.paid, 1);
  assert.equal(treatment.installPaid, 1);
  assert.equal(treatment.proceeds, 10);
  assert.equal(treatment.proceeds / treatment.installs, 5);
  assert.equal(treatment.refunds, 1);
  assert.equal(report.overall.rows[0].conversions!.global.proceeds, 12);
});

test("pre-assignment subscription chains and future money are excluded", () => {
  const report = buildVersyNoteReport([install("old"), install("future")], [
    event("old", { eventTs: start, attributionTs: start }),
    event("", { originalTransactionId: "old", transactionId: "old-renewal", name: "renewal", eventTs: start + day, attributionTs: start }),
    event("future", { eventTs: asOf + 1 }),
  ], new Map([["old", attrs()], ["future", attrs()]]), start, end, asOf);
  assert.equal(report.overall.rows[1].conversions!.global.proceeds, 0);
  assert.equal(report.overall.rows[1].installs, 2);
});

test("route, access and price are frozen independently of later mutable attributes", () => {
  const attributes = new Map([["saved", { ...attrs({ flow: "scroll_the_bible", access: "dismissible" }), onboarding_variant: "bible_widget", onboarding_paywall_access_variant: "hard" }]]);
  const report = buildVersyNoteReport([install("saved")], [], attributes, start, end, asOf);
  assert.equal(report.flows.rows.find((r) => r.version === "scroll_the_bible_note")?.installs, 1);
  assert.equal(report.flows.rows.find((r) => r.version === "bible_widget_note")?.installs, 0);
});

test("A/B results use assignment date, frozen language and country with note dropouts included", () => {
  const attributes = new Map([["new", attrs({ language: "pt", viewedAt: start + 2000, continuedAt: start + 3000, paywallViewedAt: start + 4000 })],
    ["older-install", attrs({ language: "pt", allocation: "1_2" })], ["control", attrs({ variant: "control", language: "en" })]]);
  const installs = [install("new", start, "FR"), install("older-install", start - 2 * day, "FR"), install("control", start, "GB")];
  const report = versyNoteExperiment({ installs, events: [event("new")], attributes, startMs: start, endMs: end }, asOf);
  assert.deepEqual(report.variants.map((r) => r.users), [1, 1]);
  assert.equal(report.variants[1].completed, 1);
  assert.equal(report.variants[1].proceeds, 12);
  assert.equal(report.languageVariants?.pt[1].users, 1);
  assert.equal(report.languageVariants?.en[1].users, 0);
  assert.equal(report.variants[1].countries.FR.users, 1);
  assert.equal(report.variants[1].countries.GB.users, 0);
  const installWindow = buildVersyNoteReport(installs, [], attributes, start, end, asOf);
  assert.equal(installWindow.overall.rows[1].installs, 1);
  assert.equal(installWindow.france?.rows[1].installs, 0);
});


test("incomplete transaction money cannot declare an A/B winner", () => {
  const attributes = new Map([["missing", attrs()]]);
  const report = versyNoteExperiment({ installs: [install("missing")], events: [event("missing", { netProceeds: null })],
    attributes, startMs: start, endMs: end }, asOf);
  assert.match(report.unavailableReason ?? "", /missing/);
  assert.deepEqual(report.variants, []);
  assert.deepEqual(report.languageVariants, {});
});
