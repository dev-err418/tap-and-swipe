import { z } from "zod";
import definitions from "../content/versy/experiments.json";
import type { VersyAnalyticsPlatform } from "./versy-analytics-platform";

export const platforms = ["ios", "android"] as const;
const code = z.string().regex(/^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/).max(64);
const plan = z.strictObject({
  control: code, baseline: z.number().positive(), variance: z.number().positive().optional(),
  relativeMde: z.number().positive().max(1), source: z.string().trim().min(1),
  plannedOn: z.iso.date(), retrospective: z.boolean().optional(),
});
export type LabPlan = z.infer<typeof plan>;
export const goals = ["APPU", "Retention", "Widget opt-in"] as const;
export const targetLift = { APPU: .35, Retention: .175, "Widget opt-in": .25 } as const;
const decisionTypes = ["exploratory", "pricing", "monetization"] as const;
const rollout = z.strictObject({
  name: z.string().regex(/^[A-Za-z][A-Za-z0-9]*$/),
  fallback: code.optional(), plan: plan.optional(),
  designed: z.iso.date().optional(), ready: z.iso.date().optional(),
  developmentStarted: z.iso.date().optional(),
  launched: z.iso.date().optional(), review: z.iso.date().optional(),
  analyzed: z.iso.date().optional(), decision: z.string().trim().min(1).optional(),
});
const definition = z.strictObject({
  id: code.regex(/^versy_.+_v[1-9]\d*$/), title: z.string().trim().min(1),
  hypothesis: z.string().trim().min(1), exposure: z.string().trim().min(1),
  field: code, goal: z.enum(goals), decisionType: z.enum(decisionTypes),
  variants: z.record(code, z.number().int().positive().max(99)),
  ios: rollout.optional(), android: rollout.optional(),
});
export type LabDefinition = z.infer<typeof definition>;
export type Milestones = Omit<z.infer<typeof rollout>, "name" | "fallback">;
export type LabRun = Milestones & {
  id: string; title: string; platform: VersyAnalyticsPlatform; exposure: string;
  goal: typeof goals[number]; decisionType: LabDefinition["decisionType"]; hypothesis: string; variants: Record<string, number>; field?: string;
  report?: "journey" | "pricing" | "paywalls";
};

export function validateLab(input: unknown) {
  const tests = z.array(definition).parse(input);
  const used = new Set(["route", "access_state", "schema", "onboarding_experiment", "experiment_id", "variant",
    "step", "first_visit", "distinct_steps", "tab", "placement", "product_id", "result", "plan_days", "day",
    "count", "source", "kind", "previously_absent", "onboarding_variant", "platform", "app_version"]);
  for (const test of tests) {
    const fail = (why: string) => { throw new Error(test.id + " · " + why); };
    if (!test.ios && !test.android) fail("Missing platform");
    if (Object.values(test.variants).reduce((sum, n) => sum + n, 0) !== 100) fail("Allocation must total 100");
    if (test.goal === "Widget opt-in" && test.android) fail("Requires Android widget detection");
    for (const key of [test.id, test.field]) {
      if (used.has(key)) fail("Duplicate or reserved key " + key);
      used.add(key);
    }
    for (const platform of platforms) {
      const run = test[platform];
      if (!run) continue;
      if (platform === "android") {
        const storage = "prefs." + test.id.slice(6).replace(/_v1$/, "");
        if (used.has(storage) || ["prefs.route", "prefs.started"].includes(storage)) fail("Reserved Android storage key");
        used.add(storage);
      }
      const name = platform + "." + run.name;
      if (used.has(name)) fail("Duplicate native name " + name);
      used.add(name);
      if (platform === "android" && run.fallback) fail("Android defaults to the first arm");
      if (run.fallback && !Object.hasOwn(test.variants, run.fallback)) fail("Unknown fallback");
      const plan = run.plan;
      if (run.ready && !plan) fail("Set a fixed sample plan before development");
      if (plan) {
        if (!Object.hasOwn(test.variants, plan.control)) fail("Unknown control");
        const lifted = plan.baseline * (1 + plan.relativeMde);
        if (test.goal === "Widget opt-in" ? plan.variance != null || lifted >= 1 : !plan.variance)
          fail("Invalid variance or infeasible rate target");
        if (test.goal === "Retention" && lifted > 7) fail("Active days cannot exceed seven");
        if (plan.retrospective ? !run.launched || plan.plannedOn < run.launched : run.ready && plan.plannedOn > run.ready)
          fail("Freeze the plan by the ready date");
      }
      const dates = [run.designed, run.ready, run.developmentStarted, run.launched, run.review, run.analyzed].filter((d): d is string => !!d);
      if (!dates.length || dates.some((d, i) => i && d < dates[i-1]) || ((run.developmentStarted || run.launched) && !run.ready)
        || ((run.review || run.analyzed) && !run.launched) || !!run.analyzed !== !!run.decision) fail("Invalid lifecycle");
    }
  }
  return tests;
}

/** Once shipped, the same storage key must keep the original assignment semantics. */
export function checkLaunched(previous: LabDefinition[], next: LabDefinition[]) {
  for (const before of previous) {
    for (const platform of platforms) {
      const run = before[platform];
      if (!run?.ready) continue;
      const after = next.find(test => test.id === before.id);
      if (!after?.[platform]?.ready || (run.launched && after[platform].launched !== run.launched)
        || after[platform].name !== run.name || before.field !== after.field || before.goal !== after.goal
        || before.decisionType !== after.decisionType
        || JSON.stringify(run.plan) !== JSON.stringify(after[platform].plan)
        || JSON.stringify(before.variants) !== JSON.stringify(after.variants)) {
        throw Error(before.id + " has a frozen plan on " + platform + ". Preserve the assignment and create a new version.");
      }
    }
  }
}

export const labDefinitions = validateLab(definitions);
export const nativeRuns: LabRun[] = labDefinitions.flatMap(({ ios, android, ...test }) =>
  platforms.flatMap(platform => {
    const run = platform === "ios" ? ios : android;
    return run ? [{ ...test, ...run, platform }] : [];
  }));

// Fixed Dec 16 reference cohorts. The older runs have no prospective stopping rule.
function reference(platform: VersyAnalyticsPlatform, control: string, archived = false): LabPlan {
  return { control, relativeMde: archived ? .10 : targetLift.APPU, plannedOn: "2026-12-16", retrospective: true,
    ...(platform === "ios"
      ? { baseline: 0.965012, variance: 25.13369, source: "Pooled annual price D8 proxy · 12,584 mature iOS users" }
      : { baseline: 0.508045, variance: 16.060829, source: "Pooled annual price D8 proxy · 220 mature Android users" }) };
}
const equal = (...keys: string[]) => Object.fromEntries(keys.map(key => [key, 100 / keys.length]));
// Older tests have dedicated cohort logic. Never reinterpret a price assignment as a release exposure.
const historical: LabRun[] = [
  ...platforms.map(platform => ({
    platform, id: "versy_onboarding_verso_v1", title: "Full, Verso and Shorter", decisionType: "exploratory" as const, goal: "APPU" as const,
    variants: equal("bible_widget", "verso", "bible_widget_shorter"), plan: reference(platform, "bible_widget"),
    exposure: "Welcome · equal thirds", hypothesis: "Which of the Full, Verso and Shorter onboarding flows generates the most net proceeds per user over eight days?",
    launched: platform === "ios" ? "2026-12-11" : "2026-12-12", report: "journey" as const,
  })),
  ...platforms.map(platform => ({
    platform, id: platform === "ios" ? "versy_paywall_note_v1" : "versy_android_paywall_note_v1",
    title: "Team note after reviews", decisionType: "monetization" as const, goal: "APPU" as const,
    variants: equal("control", "note"), plan: reference(platform, "control"), exposure: "Reviews · compare within market and route",
    hypothesis: "Does showing a note from the team after the reviews increase net proceeds per user over eight days?",
    launched: platform === "ios" ? "2026-10-26" : "2026-11-23", report: "paywalls" as const,
  })),
  ...([
    ["ios", "versy_yearly_price_3999_4499_v1", "Annual · €39.99 or €44.99", "2026-12-11"],
    ["android", "versy_android_yearly_price_3999_4499_4999_v1", "Annual · €39.99, €44.99 or €49.99", "2026-11-23"],
    ["android", "versy_android_recovery_price_1999_2499_v1", "Recovery · €19.99 or €24.99", "2026-11-23"],
    ["ios", "versy_yearly_price_3999_4499_4999_v1", "Annual · three prices", "2026-11-18", "2026-12-09", "Retired €49.99 and continued with two prices."],
    ["ios", "versy_recovery_price_1999_2499_v1", "Recovery · €19.99 or €24.99", "2026-11-18", "2026-12-01", "Selected €24.99 after the French pricing review."],
  ] as const).map(([platform, id, title, launched, analyzed, decision]) => ({
    platform, id, title, launched, analyzed, decision, decisionType: "pricing" as const, goal: "APPU" as const,
    variants: platform === "android" ? (id.includes("recovery") ? equal("lower","higher") : equal("lower","middle","higher"))
      : id.includes("recovery") ? equal("eur_19_99","eur_24_99")
      : id.includes("4999") ? equal("eur_39_99","eur_44_99","eur_49_99") : equal("eur_39_99","eur_44_99"),
    plan: reference(platform, platform === "android" ? "lower" : id.includes("recovery") ? "eur_19_99" : "eur_39_99", !!analyzed),
    exposure: "Saved randomized price assignment",
    hypothesis: id.includes("recovery")
      ? "Does raising the recovery offer from €19.99 to €24.99 increase net proceeds per user over eight days?"
      : id.includes("4999")
        ? "Which of the three annual prices generates the most net proceeds per user over eight days?"
        : "Does raising the annual price from €39.99 to €44.99 increase net proceeds per user over eight days?",
    report: "pricing" as const,
  })),
];
export const labRuns: LabRun[] = [...nativeRuns, ...historical];
