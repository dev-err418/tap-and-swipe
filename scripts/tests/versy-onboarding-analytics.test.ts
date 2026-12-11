import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import UserJourneyFunnel from "../../components/analytics/UserJourneyFunnel";
import { versyOnboardingAudience, versyOnboardingPaywallReached } from "../../lib/versy-onboarding-analytics";
import { userJourneyDefinition, buildUserJourney, journeyDrops, largestDropAttributes, ASSIGNED_KEY } from "../../lib/user-journey";
import { userJourneySql } from "../../lib/user-journey-queries";
import { appExperimentFlow } from "../../lib/app-experiment-flow";

test("Mexico and uncertain geography cannot enter the comparison", () => {
  assert.equal(versyOnboardingAudience("US", { country: "us" }), "comparison");
  assert.equal(versyOnboardingAudience("MX", { country: "US" }), "mexico");
  assert.equal(versyOnboardingAudience("US", { country: " mx " }), "mexico");
  for (const [install, reported] of [["unknown", "US"], ["US", "XX"], ["US", "FR"], ["US", ""], ["XX", "XX"]]) {
    assert.equal(versyOnboardingAudience(install, { country: reported }), "unknown");
  }
});

test("each flow measures its own final paywall screen", () => {
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "scroll_the_bible", widget_screen_seen: "true" }), false);
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "scroll_the_bible", scroll_bible_trial_screen_seen: "1" }), true);
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "bible_widget", bible_widget_paywall_screen_seen: "true" }), true);
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "bible_widget_shorter", scroll_bible_trial_screen_seen: "true" }), false);
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "verso", verso_paywall_screen_seen: "true" }), true);
  assert.equal(versyOnboardingPaywallReached({ onboarding_variant: "verso", bible_widget_paywall_screen_seen: "true" }), false);
});

test("current funnel includes the optional benefits branch and explicit production enrollment", () => {
  const definition = userJourneyDefinition("versy")!;
  const scroll = definition.variants.find((row) => row.key === "scroll_the_bible")!;
  assert.deepEqual(scroll.steps.map((step) => step.attribute), ["welcome", "scrollingHours", "fedYourSoul", "closeness", "familiarity", "goal", "obstacle", "reassurance", "verseStory", "readingHabit", "notifications", "reviews", "teamNote", "goDeeper", "benefits", "remindPromise", "trial"].map((key) => `versy_journey_scroll_bible_${key}_screen_seen`));
  const sql = userJourneySql(51393, definition, "2026-10-01 00:00:00", "2026-10-08 00:00:00");
  assert.match(sql, /versy_onboarding_journey_schema/);
  assert.match(sql, /value = 'production'/);
  assert.doesNotMatch(sql, /bible_widget_shorter_v1/);
  const report = buildUserJourney(definition, [
    { variant: "scroll_the_bible", key: ASSIGNED_KEY, users: 10 },
    { variant: "scroll_the_bible", key: "versy_journey_scroll_bible_trial_screen_seen", users: 4 },
  ]);
  assert.equal(report.variants.find((row) => row.key === "scroll_the_bible")?.completionShare, 0.4);
});

test("the iOS map shows the France note split and 50/50 elsewhere", () => {
  const flow = appExperimentFlow("versy")!;
  for (const route of ["bible_widget", "bible_widget_shorter"]) {
    assert.deepEqual(flow.edges.filter((edge) => edge.from === route).map((edge) => edge.to), ["reviews"]);
  }
  assert.ok(flow.edges.some((edge) => edge.from === "verso" && edge.to === "verso-reviews"));
  assert.deepEqual(flow.edges.filter((edge) => edge.from === "reviews").map((edge) => [edge.to, edge.label]),
    [["note-control", "33.33%"], ["note-note", "66.67%"]]);
  assert.match(flow.nodes.find((node) => node.id === "note-control")?.detail ?? "", /50% outside France/);
  assert.match(flow.stages.find((stage) => stage.label.includes("Note test"))?.label ?? "", /France/);
  assert.ok(flow.nodes.every((node) => !node.id.startsWith("scroll")));
  assert.deepEqual(flow.edges.filter((edge) => edge.to === "widget-paywall").map((edge) => edge.from), ["note-control", "note-note"]);
  assert.ok(flow.nodes.every((node) => node.y < flow.height));
});

test("the iOS user journey shows Verso and keeps Full Learn unhatched", () => {
  const definition = userJourneyDefinition("versy")!;
  const report = buildUserJourney(definition, definition.variants.map(({ key }) => ({ variant: key, key: ASSIGNED_KEY, users: 1 })));
  const render = (platform: "ios" | "android") => renderToStaticMarkup(createElement(UserJourneyFunnel, {
    appId: "versy", platform, report, windowLabel: "Last 7 days", funnelOnly: true,
  }));
  const ios = render("ios");
  assert.match(ios, /id="versy-user-journey"/);
  assert.match(ios, /New iOS installs · 33⅓% Full · 33⅓% Verso · 33⅓% Shorter · Full Learn is retired/);
  const funnelRows = [...ios.matchAll(/<tr class="([^"]*)"[^>]*><th scope="row"[^>]*><button[^>]*aria-label="View screens for ([^"]+)/g)];
  assert.deepEqual(funnelRows.map(([, classes, label]) => [label, classes.includes("analytics-hatched-row")]), [
    ["Bible Widget · Full", false],
    ["Verso", false],
    ["Bible Widget · Shorter", false],
    ["Bible Widget · Full · Learn", false],
    ["Bible Scroll", true],
    ["Bible Scroll · Animations", true],
    ["Bible Scroll · Videos", true],
  ]);
  assert.match(ios, /Hatched rows show retired Scroll routes/);
  assert.equal((ios.match(/aria-label="View screens for Bible Scroll[^"]*"/g) ?? []).length, 3);
  assert.doesNotMatch(render("android"), /analytics-hatched-row|Hatched rows|Full Learn is retired/);
});

// The control cohort skips benefits; this must not reset the main-path baseline.
test("optional benefits visits do not create a false reminder drop-off", () => {
  const definition = userJourneyDefinition("versy")!;
  const steps = definition.variants.find((row) => row.key === "scroll_the_bible")!.steps;
  const report = buildUserJourney(definition, [
    { variant: "scroll_the_bible", key: ASSIGNED_KEY, users: 100 },
    ...steps.map((step) => ({ variant: "scroll_the_bible", key: step.attribute,
      users: step.attribute.includes("benefits") ? 45 : step.attribute.includes("remindPromise") || step.attribute.includes("trial") ? 80 : 90 })),
  ]);
  const scroll = report.variants.find((row) => row.key === "scroll_the_bible")!;
  const drops = journeyDrops(scroll.steps, scroll.assigned);
  const benefits = drops.find((row) => row.attribute.includes("benefits"))!;
  assert.equal(benefits.branch, true);
  assert.equal(drops.find((row) => row.attribute.includes("remindPromise"))?.lost, 10);
  assert.ok(!largestDropAttributes(drops).includes(benefits.attribute));
});


test("the optional note never replaces the main journey drop-off baseline", () => {
  const definition = userJourneyDefinition("versy")!;
  for (const route of definition.variants.filter(({ key }) => key !== "verso")) {
    const reviews = route.steps.findIndex((step) => step.attribute.includes("reviews"));
    assert.ok(route.steps[reviews + 1].attribute.includes("teamNote"));
    assert.equal(route.steps[reviews + 1].branch, true);
    const result = buildUserJourney(definition, [
      { variant: route.key, key: ASSIGNED_KEY, users: 100 },
      ...route.steps.map((step) => ({ variant: route.key, key: step.attribute,
        users: step.attribute.includes("teamNote") ? 64 : 80 })),
    ]);
    const drops = journeyDrops(result.variants.find((row) => row.key === route.key)!.steps, 100);
    assert.equal(drops[reviews + 2].lost, 0);
  }
});


test("v2 has four production-only arms with exact weights, independent of historical geography", async () => {
  const { VERSY_ONBOARDING_ROUTES, VERSY_ONBOARDING_V2_VARIANTS } = await import("../../lib/versy-onboarding-routes");
  assert.ok(Math.abs(VERSY_ONBOARDING_ROUTES.reduce((sum, route) => sum + route.percent, 0) - 100) < 1e-10);
  assert.equal(VERSY_ONBOARDING_ROUTES[0].percent, 100 / 3);
  for (const route of VERSY_ONBOARDING_ROUTES.slice(1)) assert.equal(route.percent, 200 / 9);
  assert.ok(VERSY_ONBOARDING_V2_VARIANTS.every((route) => route.attributes.onboarding_experiment_id === "scroll_the_bible_v2"
    && route.attributes.versy_tracking_environment === "production"));
  for (const key of ["scroll_the_bible_animations", "scroll_the_bible_videos"]) {
    assert.equal(versyOnboardingPaywallReached({ onboarding_variant: key, scroll_bible_trial_screen_seen: "true" }), true);
    assert.equal(versyOnboardingPaywallReached({ onboarding_variant: key, bible_widget_paywall_screen_seen: "true" }), false);
    const route = userJourneyDefinition("versy")!.variants.find((route) => route.key === key)!;
    assert.deepEqual(route.steps.slice(0, 7).map((step) => step.attribute),
      ["welcome", "scrollingHours", "feed", "reading", "explanation", "search", "reviews"].map((s) => `versy_journey_scroll_bible_${s}_screen_seen`));
    assert.equal(route.steps.find((step) => step.attribute.includes("remindPromise"))?.branch, true);
    const report = buildUserJourney(userJourneyDefinition("versy")!, [
      { variant: key, key: ASSIGNED_KEY, users: 20 },
      { variant: key, key: "versy_journey_scroll_bible_trial_screen_seen", users: 7 },
    ]);
    assert.equal(report.variants.find((route) => route.key === key)?.completionShare, 7 / 20);
    assert.equal(report.variants.find((route) => route.key === "scroll_the_bible")?.assigned, 0);
  }
});
