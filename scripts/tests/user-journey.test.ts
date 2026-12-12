import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import AppOverviewPanel from "../../components/analytics/AppOverviewPanel";
import UserJourneyFunnel, { JourneyVariant } from "../../components/analytics/UserJourneyFunnel";
import { ASSIGNED_KEY, buildUserJourney, journeyDrops, largestDropAttributes, userJourneyDefinition, type UserJourneyDefinition } from "../../lib/user-journey";
import { loadUserJourney, userJourneySql } from "../../lib/user-journey-queries";

test("glow and versy journeys follow each onboarding variant", () => {
  const glow = userJourneyDefinition("glow")!;
  assert.deepEqual(glow.variants.map((variant) => variant.key), ["iam", "manifest-audio"]);
  assert.equal(glow.variantAttribute, "glow_onboarding_journey_variant");
  assert.equal(glow.minimumInstallVersion, "1.8.8");
  assert.deepEqual(glow.cohortAttributes, { glow_onboarding_journey_schema: "1", glow_tracking_environment: "production" });
  assert.equal(glow.variants[0].steps.length, 42);
  assert.equal(glow.variants[1].steps.length, 45);
  for (const variant of glow.variants) {
    assert.equal(variant.steps[0].attribute, "glow_journey_welcome_screen_seen");
    assert.equal(variant.steps.find((step) => step.paywall)?.attribute, "glow_journey_paywall_screen_seen");
    assert.equal(variant.steps.at(-2)?.attribute, "glow_journey_recovery_screen_seen");
    assert.equal(variant.steps.at(-2)?.branch, true);
    assert.equal(variant.steps.at(-1)?.attribute, "glow_journey_completed");
    assert.equal(variant.steps.find((step) => step.attribute.includes("notifications_denied"))?.branch, true);
    const trialIndex = variant.steps.findIndex((step) => step.attribute === "glow_journey_trial_access_screen_seen");
    assert.deepEqual(variant.steps.slice(trialIndex, trialIndex + 3).map(({ label }) => label),
      ["Trial introduction", "Trial reminder", "Paywall"]);
    assert.ok(variant.steps.every(({ attribute }) => !/paywall_testimonials|team_note/.test(attribute)));
    assert.equal(new Set(variant.steps.map((step) => step.attribute)).size, variant.steps.length);
    assert.equal(variant.steps.some((step) => /source|religion|zodiac|brain/.test(step.attribute)), false);
  }
  assert.equal(glow.variants[0].steps.some((step) => step.attribute.includes("affirmation_preview")), false);
  assert.equal(glow.variants[1].steps.some((step) => step.attribute.includes("affirmation_preview")), true);

  const versy = userJourneyDefinition("versy")!;
  assert.deepEqual(versy.variants.map((variant) => variant.key), ["bible_widget", "verso", "bible_widget_shorter", "bible_widget_learn", "scroll_the_bible", "scroll_the_bible_animations", "scroll_the_bible_videos"]);
  const [widget, verso, shorter, learn] = versy.variants;
  assert.equal(verso.steps[0].attribute, "versy_journey_verso_welcome_screen_seen");
  assert.equal(verso.steps.filter((step) => !step.branch).length, 28);
  assert.equal(verso.steps.find((step) => step.attribute.endsWith("verso_plan_screen_seen"))?.branch, true);
  assert.equal(verso.steps.find((step) => step.paywall)?.attribute, "versy_journey_verso_paywall_screen_seen");
  assert.equal(verso.steps.find((step) => step.attribute.endsWith("verso_teamNote_screen_seen"))?.branch, true);
  assert.deepEqual(verso.steps.slice(-7).map((step) => step.label), [
    "Reviews", "Team note (optional)", "Premium introduction", "Animated benefits", "Trial reminder", "Paywall", "Recovery offer",
  ]);
  assert.deepEqual(learn.steps.slice(1, 5).map((step) => step.label), [
    "Bible reading experience", "Bible reading obstacle", "First topic", "Preferred study format",
  ]);
  assert.ok(learn.steps.every((step) => !/_(?:icon|theme)_screen_seen/.test(step.attribute)));
  assert.equal(learn.steps.find((step) => step.attribute.endsWith("_teamNote_screen_seen"))?.branch, true);
  assert.equal(widget.steps[0].attribute, "versy_journey_bible_widget_entry_screen_seen");
  assert.equal(widget.steps.find((step) => step.paywall)?.attribute, "versy_journey_bible_widget_paywall_screen_seen");
  assert.equal(widget.steps.at(-1)?.branch, true);
  assert.equal(versy.variantAttribute, "versy_onboarding_journey_variant");
  assert.deepEqual(versy.cohortAttributes, { versy_onboarding_journey_schema: "2", versy_tracking_environment: "production" });
  assert.equal(shorter.steps.length, widget.steps.length - 2);
  assert.deepEqual(widget.steps.filter((step) => !shorter.steps.some((other) => other.attribute === step.attribute)).map((step) => step.attribute), [
    "versy_journey_bible_widget_habit_screen_seen", "versy_journey_bible_widget_relationshipWithGod_screen_seen",
  ]);
  assert.equal(shorter.steps.find((step) => step.branch)?.attribute, "versy_journey_bible_widget_notificationsDenied_screen_seen");
  assert.equal(shorter.steps.at(-1)?.branch, true);
  assert.equal(shorter.steps.at(-1)?.attribute, "versy_journey_bible_widget_recovery_screen_seen");
  const sql = userJourneySql(123, versy, "2026-10-06 00:00:00.000", "2026-10-07 00:00:00.000");
  assert.match(sql, /versy_onboarding_journey_schema/);
  assert.match(sql, /versy_tracking_environment/);
  assert.doesNotMatch(sql, /short-1-prayer/);
});

test("Poky journeys match historical intro and plan combinations plus B v2", () => {
  const poky = userJourneyDefinition("poky")!;
  assert.equal(poky.variantAttribute, "onboarding_variant");
  assert.deepEqual(poky.variants.map((variant) => variant.key), ["control_plan_a", "control_plan_b", "animated_plan_a", "animated_plan_b", "control_plan_b_v2", "animated_plan_b_v2"]);
  for (const variant of poky.variants) {
    assert.equal(variant.steps.some((step) => step.attribute === "customizing_plan_screen_seen"), !variant.key.endsWith("_v2"));
    assert.equal(variant.steps[0].attribute, "welcome_screen_seen");
    assert.equal(variant.steps.at(-1)?.attribute, "onboarding_paywall_screen_seen");
    assert.equal(variant.steps.at(-1)?.paywall, true);
    assert.equal(variant.steps.at(-3)?.label, variant.key.endsWith("_v2") ? "Plan B v2" : variant.key.endsWith("_a") ? "Plan A" : "Plan B");
    assert.equal(variant.steps.some((step) => step.attribute === "animated_plan_intro_screen_seen"), variant.key.startsWith("animated_"));
    assert.equal(variant.steps.length, (variant.key.startsWith("animated_") ? 25 : 24) - (variant.key.endsWith("_v2") ? 1 : 0) + (variant.key.endsWith("_plan_b") ? 0 : 1));
    assert.equal(variant.steps.some((step) => step.attribute === "doctor_recommended_screen_seen"), false);
    assert.equal(variant.steps.some((step) => step.attribute === "notifications_screen_seen"), !variant.key.endsWith("_plan_b"));
    if (variant.key.endsWith("_a")) assert.equal(variant.steps.find((step) => step.attribute === "notifications_screen_seen")?.branch, true);
    assert.equal(variant.steps.some((step) => step.attribute === "current_weight_screen_seen"), false);
    assert.equal(variant.steps.find((step) => step.attribute === "starting_point_screen_seen")?.branch, true);
    const genderIndex = variant.steps.findIndex((step) => step.attribute === "gender_screen_seen");
    assert.equal(variant.steps[genderIndex + 1].attribute, "first_name_screen_seen");
    const goalIndex = variant.steps.findIndex((step) => step.attribute === "goal_weight_screen_seen");
    assert.deepEqual(variant.steps.slice(goalIndex + 1, goalIndex + 3).map((step) => step.attribute), [
      "weight_left_screen_seen", "pace_screen_seen",
    ]);
    assert.deepEqual(variant.steps.slice(-3).map((step) => step.attribute), [
      "custom_plan_screen_seen", "review_support_screen_seen", "onboarding_paywall_screen_seen",
    ]);
    assert.equal(new Set(variant.steps.map((step) => step.attribute)).size, variant.steps.length);
    assert.equal(variant.steps.some((step) => step.attributeKey || step.attributeSuffix), false);
  }
  assert.deepEqual(poky.cohortAttributes, { poky_onboarding_journey_schema: "1", poky_tracking_environment: "production" });
});

test("Poky SQL requires production enrollment and keeps views separate from requests", () => {
  const sql = userJourneySql(49771, userJourneyDefinition("poky")!, "2026-10-01 00:00:00.000", "2026-10-04 00:00:00.000");
  assert.match(sql, /applicationId = 49771/);
  assert.match(sql, /countIf\(key = 'poky_tracking_environment' AND value = 'production'\) > 0/);
  assert.match(sql, /countIf\(key = 'poky_onboarding_journey_schema' AND value = '1'\) > 0/);
  assert.match(sql, /onboarding_paywall_screen_seen/);
  assert.match(sql, /firstInstallDate >=/);
  assert.doesNotMatch(sql, /gp1_p_|paywall_placement|firstName|profileCurrentWeightLb/);
});

test("Poky reports all assigned users and actual paywall views in each variant", async () => {
  const report = await loadUserJourney(async <T,>() => [
    { variant: "control_plan_b", key: ASSIGNED_KEY, users: "100" },
    { variant: "control_plan_b", key: "welcome_screen_seen", users: "100" },
    { variant: "control_plan_b", key: "custom_plan_screen_seen", users: "50" },
    { variant: "control_plan_b", key: "onboarding_paywall_screen_seen", users: "40" },
    { variant: "animated_plan_a", key: ASSIGNED_KEY, users: "80" },
    { variant: "animated_plan_a", key: "welcome_screen_seen", users: "80" },
    { variant: "animated_plan_a", key: "onboarding_paywall_screen_seen", users: "20" },
  ] as T[], "poky", 49771, "2026-10-01 00:00:00.000", "2026-10-04 00:00:00.000");
  assert.equal(report.status, "ready");
  assert.deepEqual(report.variants.map((variant) => variant.completionShare), [0, 0.4, 0.25, 0, 0, 0]);
  const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { report: { ...report, versions: undefined }, windowLabel: "Last 7 days" }));
  assert.match(html, /No intro · Plan B/);
  assert.match(html, /Animated intro · Plan A/);
  assert.doesNotMatch(html, /Earlier journeys cannot be reconstructed/);
  assert.match(html, /View screens for/);
  assert.doesNotMatch(html, /See graph|Funnel graph/);
});

test("Poky empty and failed queries remain explicit", async () => {
  const empty = buildUserJourney(userJourneyDefinition("poky")!, []);
  assert.equal(empty.status, "empty");
  assert.match(empty.note!, /Plan B v2/);
  const failed = await loadUserJourney(async () => { throw new Error("Query failed"); }, "poky", 49771, "2026-10-01 00:00:00.000", "2026-10-04 00:00:00.000");
  assert.equal(failed.status, "unavailable");
  assert.equal(failed.variants.length, 0);
});

test("screen reach is a share of assigned installs in that variant", () => {
  const definition = userJourneyDefinition("glow")!;
  const report = buildUserJourney(definition, [
    { variant: "manifest-audio", key: ASSIGNED_KEY, users: 100 },
    { variant: "manifest-audio", key: "glow_journey_welcome_screen_seen", users: 100 },
    { variant: "manifest-audio", key: "glow_journey_widget_screen_seen", users: 40 },
    { variant: "manifest-audio", key: "glow_journey_trial_reminder_screen_seen", users: 70 },
    { variant: "iam", key: ASSIGNED_KEY, users: 0 },
    { variant: "other", key: ASSIGNED_KEY, users: 9 },
  ]);
  assert.equal(report.status, "ready");
  assert.deepEqual(report.variants.map((variant) => variant.key), ["iam", "manifest-audio"]);
  const copy = report.variants[1];
  assert.equal(copy.assigned, 100);
  assert.equal(copy.steps[0].share, 1);
  assert.equal(copy.steps.find((step) => step.attribute === "glow_journey_widget_screen_seen")?.share, 0.4);
  assert.equal(copy.steps.find((step) => step.attribute === "glow_journey_trial_reminder_screen_seen")?.users, 70);
  assert.equal(copy.steps.find((step) => step.attribute === "glow_journey_age_screen_seen")?.users, 0);
  assert.equal(copy.completionShare, 0);

  const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { report: { ...report, versions: undefined }, windowLabel: "Last 7 days" }));
  assert.match(html, /User journey/);
  assert.match(html, /manifest-audio/);
  assert.match(html, /View screens for/);
  assert.doesNotMatch(html, /See graph|Funnel graph/);
  const graph = renderToStaticMarkup(createElement(JourneyVariant, { variant: copy }));
  assert.match(graph, /100/);
  assert.match(graph, /Widget/);
  assert.match(html, /IAM/);
});

test("completion is paywall reach, and the three steepest main-path drops are marked", () => {
  const definition: UserJourneyDefinition = {
    title: "User journey",
    variantAttribute: "onboarding_variant",
    variants: [{
      key: "iam",
      label: "IAM",
      steps: [
        { attribute: "a", label: "A" },
        { attribute: "b", label: "B" },
        { attribute: "c", label: "C", branch: true },
        { attribute: "paywall_seen", label: "Paywall", paywall: true },
      ],
    }],
  };
  const report = buildUserJourney(definition, [
    { variant: "iam", key: ASSIGNED_KEY, users: 100 },
    { variant: "iam", key: "a", users: 90 },
    { variant: "iam", key: "b", users: 50 },
    { variant: "iam", key: "c", users: 5 },
    { variant: "iam", key: "paywall_seen", users: 40 },
  ]);
  const variant = report.variants[0];
  assert.equal(variant.completionShare, 0.4);
  const drops = journeyDrops(variant.steps, variant.assigned);
  assert.equal(drops.find((drop) => drop.attribute === "b")?.lost, 40);
  assert.equal(drops.find((drop) => drop.attribute === "paywall_seen")?.lost, 10);
  assert.equal(drops.find((drop) => drop.attribute === "c")?.branch, true);
  assert.deepEqual(largestDropAttributes(drops), ["b", "a", "paywall_seen"]);
  const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { report: { ...report, versions: undefined }, windowLabel: "Last 7 days" }));
  assert.match(html, /IAM/);
  const graph = renderToStaticMarkup(createElement(JourneyVariant, { variant }));
  assert.match(graph, /40%/);
  assert.match(graph, /#40/);
});

test("a variant with no screen attributes stays out of the chart", () => {
  const report = buildUserJourney(userJourneyDefinition("versy")!, [
    { variant: "bible_widget_shorter", key: ASSIGNED_KEY, users: 12 },
  ]);
  assert.equal(report.variants.find((variant) => variant.key === "bible_widget_learn")?.assigned, 0);
  const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { report: { ...report, versions: undefined }, windowLabel: "Last 7 days" }));
  assert.match(html, /View screens for/);
  assert.doesNotMatch(html, /See graph|Funnel graph/);
  const graph = renderToStaticMarkup(createElement(JourneyVariant, { variant: report.variants.find((variant) => variant.key === "bible_widget_shorter")! }));
  assert.match(graph, /none of them have a screen-reached attribute yet/);
  assert.doesNotMatch(html, /bible_widget_entry_screen_seen/);
});

test("journey sql stays inside the install window and the variant list", () => {
  const glow = userJourneyDefinition("glow")!;
  const sql = userJourneySql(54736, glow, "2026-09-18 00:00:00.000", "2026-09-25 00:00:00.000");
  assert.match(sql, /applicationId = 54736/);
  assert.match(sql, /firstInstallDate >=/);
  assert.match(sql, /'iam', 'manifest-audio'/);
  assert.match(sql, /welcome_screen_seen/);
  assert.match(sql, /glow_journey_paywall_screen_seen/);
  assert.match(sql, /glow_onboarding_journey_variant/);
  assert.match(sql, /countIf\(key = 'glow_tracking_environment' AND value = 'production'\) > 0/);
  assert.match(sql, /countIf\(key = 'glow_onboarding_journey_schema' AND value = '1'\) > 0/);
  assert.doesNotMatch(sql, /gp1_p_|__onboarding_complete_copy/);
  const versy = userJourneySql(51393, userJourneyDefinition("versy")!, "2026-09-18 00:00:00.000", "2026-09-25 00:00:00.000");
  assert.match(versy, /bible_widget_paywall_screen_seen/);
  assert.match(versy, /'bible_widget', 'verso', 'bible_widget_shorter', 'bible_widget_learn'/);
  assert.doesNotMatch(versy, /onboarding_short_prayer/);
  assert.match(versy, /versy_onboarding_journey_variant/);
  assert.match(versy, /versy_onboarding_journey_schema/);
  assert.doesNotMatch(versy, /HAVING tuple/);
  assert.doesNotMatch(sql, /HAVING tuple/);
  assert.throws(() => userJourneySql(54736, glow, "2026-09-18'; drop", "2026-09-25 00:00:00.000"));
});

test("Versy shows both families before data arrives and keeps the shorter route distinct", () => {
  const definition = userJourneyDefinition("versy")!;
  const empty = buildUserJourney(definition, []);
  const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { report: empty, windowLabel: "Last 7 days" }));
  assert.match(html, /Bible Widget/);
  assert.match(html, /Bible Scroll/);
  assert.match(html, /Bible Widget · Full/);
  assert.match(html, /Shorter/);
  assert.match(html, /View screens for/);
  assert.doesNotMatch(html, /See graph|Funnel graph/);
  const graph = renderToStaticMarkup(createElement(JourneyVariant, { variant: empty.variants[0] }));
  assert.match(graph, /No tracked Bible Widget installs/);
  assert.equal(empty.status, "empty");
  assert.ok(empty.variants.every((row) => row.completionShare === 0 && !row.recorded));
  const widget = definition.variants[0];
  assert.equal(widget.steps.find((step) => step.attribute === "versy_journey_bible_widget_reviews_screen_seen")?.branch, true);
  const report = buildUserJourney(definition, [
    { variant: "scroll_the_bible", key: ASSIGNED_KEY, users: 10 },
    { variant: "scroll_the_bible", key: "scroll_bible_trial_screen_seen", users: 8 },
  ]);
  assert.equal(report.variants[2].completionShare, 0, "old screen flags cannot become current-flow visits");
});

for (const appId of ["glow", "versy"] as const) {
  test(`${appId} offers journey graphs from the table when version metrics exist`, () => {
    const report = buildUserJourney(userJourneyDefinition(appId)!, []);
    report.versions = [{ version: "1.2.3", installs: 0, tracked: 0, variants: [] }];
    const html = renderToStaticMarkup(createElement(UserJourneyFunnel, { appId, report, windowLabel: "Last 7 days" }));
    assert.match(html, /Onboarding funnel/);
    assert.match(html, appId === "glow" ? /manifest-audio/ : /Bible Scroll/);
    assert.match(html, /View screens for/);
    assert.doesNotMatch(html, /See graph|Funnel graph/);
    assert.doesNotMatch(html, /Conversions by first-seen version/);
  });
}

for (const appId of ["glow", "versy"] as const) {
  test(`${appId} Data tab renders a journey below market version metrics`, () => {
    const html = renderToStaticMarkup(createElement(AppOverviewPanel, {
      appId, installs: 0, windowLabel: "Last 7 days", trend: [], countries: [], plans: [], retention: [],
      userJourney: buildUserJourney(userJourneyDefinition(appId)!, []),
      markets: { slices: {} } as NonNullable<Parameters<typeof AppOverviewPanel>[0]["markets"]>,
    }));
    assert.match(html, /No known first-seen versions/);
    assert.match(html, /Onboarding funnel/);
    assert.match(html, appId === "glow" ? /manifest-audio/ : /Bible Scroll/);
  });
}
