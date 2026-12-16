import { jStat } from "jstat";
import type { MobileAppAnalytics } from "./mobile-app-analytics";
import type { LabRun } from "./versy-lab";
import type { ArmResult } from "./versy-lab-report";
import type { ExperimentReadiness } from "./experiment-stats";

const alpha = .05, power = .8;
const z = (p: number) => jStat.normal.inv(p, 0, 1);
const day = 86_400_000;

export type Comparison = { variant: string; difference: number; adjustedP: number };
export type LabReadiness = ExperimentReadiness & {
  targets: Record<string, number>;
  comparisons: Comparison[];
  hold: string | null;
  waitingForWeek: boolean;
  credited: number;
};
export type Progress = Record<string, LabReadiness>;

// Solve for the whole experiment at the declared traffic split. Each contrast
// gets 80% power at its MDE and an equal share of the two-sided family error.
export function sampleTargets({variants, goal, plan}: Pick<LabRun, "variants" | "goal" | "plan">) {
  if (!plan) throw Error("Missing sample plan");
  const arms = Object.entries(variants);
  const c = variants[plan.control] / 100;
  const p = plan.baseline, delta = p * plan.relativeMde, q = p + delta;
  const critical = z(1 - alpha / (2 * (arms.length - 1)));
  if (!c || arms.length < 2 || delta <= 0 || (goal !== "APPU" && q >= 1)) throw Error("Invalid sample plan");
  let total = 0;
  for (const [key, weight] of arms) {
    if (key === plan.control) continue;
    const t = weight / 100;
    const pooled = (c * p + t * q) / (c + t);
    const nullVariance = goal === "APPU" ? plan.variance! * (1/c + 1/t) : pooled * (1-pooled) * (1/c + 1/t);
    const altVariance = goal === "APPU" ? nullVariance : p * (1-p) / c + q * (1-q) / t;
    total = Math.max(total, ((critical * Math.sqrt(nullVariance) + z(power) * Math.sqrt(altVariance)) / delta) ** 2);
  }
  if (!Number.isSafeInteger(Math.ceil(total)) || total <= 0) throw Error("Invalid sample size");
  return Object.fromEntries(arms.map(([key, weight]) => [key, Math.max(50, Math.ceil(total * weight / 100))]));
}

export function twoSidedRateP(a: number, x: number, b: number, y: number) {
  const pooled = (x+y)/(a+b);
  const se = Math.sqrt(pooled * (1-pooled) * (1/a + 1/b));
  return se ? 2 * jStat.normal.cdf(-Math.abs(x/a - y/b) / se, 0, 1) : 1;
}

// Welch contrast also supports exploratory differences of differences.
export function moneyContrast(arms: { n: number; variance: number }[], difference: number) {
  const terms = arms.map(a => a.variance / a.n);
  const sum = terms.reduce((a,b) => a+b, 0);
  const df = sum ** 2 / terms.reduce((v,t,i) => v + t ** 2 / (arms[i].n - 1), 0);
  return sum > 0 ? 2 * jStat.studentt.cdf(-Math.abs(difference) / Math.sqrt(sum), df) : 1;
}

export function assess(run: LabRun, rows: ArmResult[], asOf: number): LabReadiness {
  const plan = run.plan!;
  const targets = sampleTargets(run);
  const keys = Object.keys(targets);
  const samples = keys.map(key => rows.find(r => r.experiment === run.id && r.variant === key));
  const required = Object.values(targets).reduce((a,b) => a+b,0);
  const observed = samples.reduce((n,r) => n + (r?.eligible ?? 0), 0);
  const credited = samples.reduce((n,r,i) => n + Math.min(r?.eligible ?? 0, targets[keys[i]]), 0);
  const users = samples.reduce((n,r) => n + (r?.users ?? 0), 0);
  const chi = samples.reduce((sum,row,i) => {
    const expected = users * run.variants[keys[i]] / 100;
    return expected ? sum + ((row?.users ?? 0) - expected) ** 2 / expected : sum;
  }, 0);
  const imbalance = keys.every(k => users * run.variants[k] >= 500) && jStat.chisquare.cdf(chi, keys.length - 1) > .999;
  const money = run.goal === "APPU";
  const firstAt = Math.min(...samples.map(r => r?.firstAt ?? Infinity));
  const waitingForWeek = !!run.launched && Number.isFinite(firstAt) && asOf < firstAt + 7 * day;
  const hold = !run.launched || !Number.isFinite(firstAt) ? "Waiting for a recorded first exposure."
    : waitingForWeek ? "Wait for seven full days after first exposure."
    : imbalance ? "Unexpected traffic split. Check assignment and tracking."
    : samples.some(r => r && r.eligible && money && r.proceeds == null) ? "Missing D8 proceeds."
    : credited < required ? "Waiting for every variant to reach its target."
    : samples.some(r => !r || r.successes < 10 || (money ? !(r.variance! > 0) : r.eligible-r.successes < 10))
      ? "Too few outcomes to estimate uncertainty." : null;
  const comparisons: Comparison[] = [];
  if (!hold) {
    const a = samples[keys.indexOf(plan.control)]!;
    const value = (row: ArmResult) => (money ? row.proceeds! : row.successes) / row.eligible;
    for (const b of samples) {
      if (!b || b === a) continue;
      const difference = value(b) - value(a);
      const p = money ? moneyContrast([a,b].map(r => ({n:r.eligible,variance:r.variance!})), difference)
        : twoSidedRateP(a.eligible,a.successes,b.eligible,b.successes);
      comparisons.push({variant:b.variant, difference, adjustedP:Math.min(1, p * (keys.length - 1))});
    }
  }
  return { targets, comparisons, hold, waitingForWeek, observed, credited, required, remaining: required-credited,
    progress: credited / required, status: credited < required ? "collecting" : "inconclusive",
    minimumDetectableEffect: plan.relativeMde, confidenceLevel: 1-alpha, power,
    estimatedDaysRemaining: null, estimatedCompletionAt: null, reason: null };
}

export function releaseProgress(runs: LabRun[], rows: ArmResult[], now = Date.now()): Progress {
  return Object.fromEntries(runs.filter(r => r.plan && r.launched).map(run => [run.id, assess(run, rows, now)]));
}

export function proceedsRows(runs: LabRun[], app: Pick<MobileAppAnalytics, "yearlyPriceComparison" | "versyPaywallComparison">): ArmResult[] {
  const prices = app.yearlyPriceComparison;
  return runs.flatMap(run => {
    if (run.report !== "pricing" && run.report !== "paywalls") return [];
    const comparison = run.report === "paywalls" ? app.versyPaywallComparison?.noteExperiment?.overall
      : run.id.includes("_recovery_") ? prices?.recovery
      : run.platform === "ios" ? prices?.annualByExperiment?.[run.id] : prices?.current;
    if (!comparison || comparison.status === "unavailable") return [];
    return comparison.rows.map(row => {
      const metric = row.conversions?.global;
      return { experiment:run.id, variant:row.version, firstAt:row.run?.firstAt, users:row.installs, eligible:metric?.day8?.users ?? 0,
        successes:metric?.day8Paid ?? 0, proceeds:metric?.day8?.proceeds ?? null, variance:metric?.day8Variance ?? null };
    });
  });
}
