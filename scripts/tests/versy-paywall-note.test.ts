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

test("day-eight flow rows use saved randomized assignments and the same revenue window", () => {
  const cutoff = start + 8 * day + 1000;
  const attributes = new Map<string, Record<string, string>>([
    ["note", attrs()],
    ["note-dropout", attrs({ viewedAt: start + 2000 })],
    ["control", attrs({ variant: "control" })],
    ["young-note", attrs({ assignedAt: asOf - day })],
    ["legacy", historicalAttrs("bible_widget")],
    ["older-version", attrs({ variant: "control" })],
    ["wrong-flow", { ...attrs({ flow: "scroll_the_bible" }), onboarding_variant: "bible_widget" }],
  ]);
  const installs = [...attributes.keys()].map((id) => id === "older-version"
    ? { ...install(id), appVersion: "1.2.5" } : install(id));
  const conversion = event("", { originalTransactionId: "note", transactionId: "conversion",
    name: "renewal", purchasedAt: cutoff, eventTs: cutoff + day, attributionTs: cutoff + day, netProceeds: 20 });
  const report = buildVersyPaywallComparison([...installs, install("note", start + day)], [
    event("note", { periodType: "trial", netProceeds: 0, expiresAt: cutoff }), conversion, conversion,
    event("", { originalTransactionId: "note", transactionId: "refund", name: "cancellation", isRefund: true,
      purchasedAt: cutoff, eventTs: cutoff + 2 * day, netProceeds: -20 }),
    event("control", { netProceeds: 18 }),
    event("", { originalTransactionId: "control", transactionId: "refund", name: "cancellation", isRefund: true,
      eventTs: cutoff - 1, netProceeds: -4 }),
    event("", { originalTransactionId: "control", transactionId: "late", name: "renewal", eventTs: cutoff + 1 }),
    event("note", { originalTransactionId: "preexisting", transactionId: "old", eventTs: start }),
    event("", { originalTransactionId: "preexisting", transactionId: "old-renewal", name: "renewal", eventTs: start + day }),
    event("legacy", { netProceeds: 999 }), event("older-version", { netProceeds: 999 }),
  ], attributes, asOf).noteExperiment!;
  const rows = report.day8!.fiftyFifty;
  const widgets = rows.filter((row) => row.flow === "bible_widget");
  assert.deepEqual(widgets.map(({ arm, enrolled, mature, trials, paid, proceeds }) => [arm, enrolled, mature, trials, paid, proceeds]),
    [["control", 1, 1, 0, 1, 14], ["note", 3, 2, 1, 1, 20]]);
  assert.equal(rows.find((row) => row.flow === "scroll_the_bible" && row.arm === "note")?.enrolled, 1);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, country: "FR" }));
  assert.match(html, /Installed on v1\.2\.6\+/);
  const testCard = html.split("Old note vs new note")[0];
  assert.match(testCard, /D8 APPU/);
  assert.match(testCard, /\$10\.00/);
  assert.match(testCard, /analytics-hatched-row/);
  assert.doesNotMatch(testCard, /Paywall flows · note variants|Win %|APPU lift|realized/);
});

test("invalid saved note assignments cannot be relabelled as historical users", () => {
  const report = buildVersyPaywallComparison([install("invalid"), install("legacy")], [], new Map<string, Record<string, string>>([
    ["invalid", { ...historicalAttrs("bible_widget"), [VERSY_NOTE_ATTRIBUTE]: "{" }],
    ["legacy", historicalAttrs("bible_widget")],
  ]), asOf).noteExperiment!;
  assert.equal(report.day8!.fiftyFifty.find((row) => row.flow === "bible_widget" && row.arm === "control")?.enrolled, 0);
  assert.equal(report.day8!.warnings.length, 1);
  assert.equal(report.overall.warnings.length, 1);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report }));
  assert.match(html, /invalid team-note assignments were excluded/);
  assert.doesNotMatch(html, /Note seen:|Continued:|Reached paywall:|Preview reviews and note/);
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
  const day8 = report.slices.FR.versyPaywallComparison!.noteExperiment!.day8!;
  assert.deepEqual(day8.warnings, []);
  assert.equal(day8.fiftyFifty.find((row) => row.flow === "bible_widget" && row.arm === "control")?.enrolled, 1);
  const note = day8.fiftyFifty.find((row) => row.flow === "scroll_the_bible" && row.arm === "note")!;
  assert.deepEqual([note.enrolled, note.trials], [1, 1]);
  assert.equal(day8.fiftyFifty.find((row) => row.flow === "bible_widget" && row.arm === "note")?.enrolled, 0);
  const experiment = versyNoteExperiment({ installs, events, attributes, startMs: start, endMs: end }, asOf);
  assert.deepEqual(experiment.languageVariants?.fr.map((row) => [row.installs, row.trials]), [[1, 0], [1, 1]]);
});

test("the note test shows the France split alongside 50/50 outside France", () => {
  const definition = appExperimentMap("versy")?.tests.find((test) => test.id === VERSY_NOTE_EXPERIMENT);
  assert.match(definition?.scope ?? "", /50\/50 outside France/);
  assert.deepEqual(definition?.branches.map((branch) => [branch.id, branch.percent]), [["control", 100 / 3], ["note", 200 / 3]]);
  const report = versyNoteExperiment({ installs: [], events: [], attributes: new Map(), startMs: start, endMs: end }, asOf);
  assert.match(report.planningNote ?? "", /France uses the 2:1 test on Verso and the Widget routes/);
  assert.equal(report.randomized, true);
  assert.deepEqual(report.variants.map((variant) => variant.key), ["control", "note"]);
});

test("France shows both arms for Verso and the Widget routes without counting historical controls", () => {
  const flows = ["bible_widget", "bible_widget_shorter", "bible_widget_learn", "verso"] as const;
  const attributes = new Map<string, Record<string, string>>(flows.flatMap((flow) => (["control", "note"] as const).map((variant) =>
    [`${flow}-${variant}`, attrs({ variant, flow, allocation: "1_2", assignedAt: asOf - day })] as const)));
  attributes.set("historical-control", attrs({ variant: "control" }));
  const installs = [...attributes.keys()].map((id) => install(id, start, "FR"));
  const { slices } = buildAppCountryComparisons({ appId: "versy", installs, attributes, events: [event("bible_widget_learn-note", { eventTs: asOf - 1000 })],
    asOf, countries: [{ country: "FR", proceeds: 12 }], journey: null });
  const report = slices.FR.versyPaywallComparison!.noteExperiment!;
  assert.deepEqual(report.france?.rows.map((row) => [row.installs, row.conversions!.global.proceeds]), [[4, 0], [4, 12]]);
  assert.deepEqual(report.overall.rows.map((row) => row.installs), [1, 0]);
  for (const flow of flows) {
    assert.deepEqual(report.day8!.france.filter((row) => row.flow === flow).map((row) => [row.enrolled, row.mature]), [[1, 0], [1, 0]]);
  }
  assert.equal(parseVersyNoteAssignment(attrs({ allocation: "50_50", flow: "verso" }), asOf)?.flow, "verso");
  assert.equal(parseVersyNoteAssignment(attrs({ allocation: "1_2", flow: "scroll_the_bible" }), asOf), null);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report, country: "FR" }));
  const testTable = html.split("Team note A/B test")[1].split("Old note vs new note")[0];
  assert.match(testTable, /France restart · 2:1/);
  assert.match(testTable, /Original France test · 50\/50/);
  assert.match(testTable.split("Original France test")[0], /Waiting for eight full days of follow-up/);
  assert.doesNotMatch(testTable.split("Original France test")[0], /\$0\.00/);
  const cached = renderToStaticMarkup(createElement(VersyPaywallNotePanel, {
    report: { ...report, day8: undefined }, country: "FR",
  }));
  assert.match(cached, /Day-eight results will appear after the next refresh/);
  assert.doesNotMatch(cached, /Paywall flows · note variants|Reviews → paywall · 1\/3/);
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

test("earlier 20/80 assignments stay outside the 50/50 and France restart tables", () => {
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
  assert.deepEqual(report.day8!.fiftyFifty.filter((row) => row.flow !== null).map((row) => [row.enrolled, row.proceeds]), Array(VERSY_NOTE_FLOWS.length * 2).fill([1, 12]));
  assert.ok(report.day8!.france.every((row) => row.enrolled === 0));
  const expectedTotals = Array(2).fill([VERSY_NOTE_FLOWS.length, VERSY_NOTE_FLOWS.length * 12]);
  assert.deepEqual(report.overall.rows.map((row) => [row.installs, row.conversions!.global.proceeds]), expectedTotals);
  assert.deepEqual(report.overall.warnings, []);
  const experiment = versyNoteExperiment({ installs, events, attributes, startMs: start, endMs: end }, asOf);
  assert.deepEqual(experiment.variants.map((row) => [row.users, row.proceeds]), expectedTotals);
});

test("all assigned nonpayers, including note dropouts, stay in their frozen flow", () => {
  const attributes = new Map(VERSY_NOTE_FLOWS.flatMap(({ key }) => [
    [key, attrs({ flow: key, access: "dismissible", variant: "control" })], [`${key}_note`, attrs({ flow: key, access: "dismissible", viewedAt: start + 2000 })],
  ] as [string, Record<string, string>][]));
  attributes.set("legacy", { versy_tracking_environment: "production", onboarding_offer_variant: "current" });
  const report = buildVersyNoteReport([...attributes.keys()].map((id) => install(id)), [], attributes, start, end, asOf);
  assert.deepEqual(report.overall.rows.map((r) => r.installs), Array(2).fill(VERSY_NOTE_FLOWS.length));
  assert.deepEqual(report.day8!.fiftyFifty.filter((row) => row.flow !== null).map((row) => [row.enrolled, row.mature, row.proceeds]), Array(VERSY_NOTE_FLOWS.length * 2).fill([1, 1, 0]));
  assert.deepEqual(report.reached.note, { note: VERSY_NOTE_FLOWS.length, continued: 0, paywall: 0 });
  assert.equal(report.overall.rows[1].conversions!.global.proceeds, 0);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report }));
  assert.doesNotMatch(html, /<details|<summary|Compare within each onboarding flow/);
  assert.match(html, /Team note A\/B test/);
  for (const { label } of VERSY_NOTE_FLOWS) {
    assert.ok(html.includes(`View screens for ${label} · No Note"`));
    assert.ok(html.includes(`View screens for ${label} · Note"`));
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
  assert.equal(report.day8!.fiftyFifty.find((row) => row.flow === "scroll_the_bible" && row.arm === "note")?.enrolled, 1);
  assert.equal(report.day8!.fiftyFifty.find((row) => row.flow === "bible_widget" && row.arm === "note")?.enrolled, 0);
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
  const installs = [install("missing")];
  const events = [event("missing", { netProceeds: null })];
  const report = versyNoteExperiment({ installs, events,
    attributes, startMs: start, endMs: end }, asOf);
  assert.match(report.unavailableReason ?? "", /missing/);
  assert.deepEqual(report.variants, []);
  assert.deepEqual(report.languageVariants, {});
  const details = buildVersyNoteReport(installs, events, attributes, start, end, asOf);
  const missing = details.day8!.fiftyFifty.find((row) => row.flow === "bible_widget" && row.arm === "note");
  assert.deepEqual([missing?.mature, missing?.proceeds], [1, null]);
  const html = renderToStaticMarkup(createElement(VersyPaywallNotePanel, { report: details }));
  assert.match(html, /Some day-eight transaction amounts are unavailable/);
});
