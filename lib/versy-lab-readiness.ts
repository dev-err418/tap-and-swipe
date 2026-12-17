import { jStat } from "jstat";
import type { MobileAppAnalytics } from "./mobile-app-analytics";
import type { LabRun } from "./versy-lab";
import type { ArmResult } from "./versy-lab-report";
import type { ExperimentReadiness } from "./experiment-stats";

const power = .8;
type Decision = Pick<LabRun, "decisionType">;
export function confidenceFor(...runs: Decision[]) {
  // A joint contrast inherits the stricter policy of either intervention.
  return runs.every(run => run.decisionType === "exploratory") ? .90 : .95;
}

export function meetsThreshold(adjustedP: number, confidence: number) {
  return adjustedP < (confidence === .90 ? .10 : .05);
}
const z = (p: number) => jStat.normal.inv(p, 0, 1);
const day = 86_400_000;

export type Comparison = { variant: string; difference: number; adjustedP: number; significant: boolean };
export type LiftPreview = { difference: number; standardError: number };
export type LabReadiness = ExperimentReadiness & {
  targets: Record<string, number>;
  comparisons: Comparison[];
  previews: Record<string, LiftPreview>;
  hold: string | null;
  waitingForWeek: boolean;
  dailyExposures: number | null;
  trafficDays: number | null;
  credited: number;
};
export type Progress = Record<string, LabReadiness>;

// Solve for the whole experiment at the declared traffic split. Each contrast
// gets 80% power at its MDE and an equal share of the two-sided family error.
export function sampleTargets(run: Pick<LabRun, "variants" | "goal" | "plan" | "decisionType">) {
  const {variants, goal, plan} = run;
  const alpha = 1 - confidenceFor(run);
  if (!plan) throw Error("Missing sample plan");
  const arms = Object.entries(variants);
  const c = variants[plan.control] / 100;
  const p = plan.baseline, delta = p * plan.relativeMde, q = p + delta;
  const critical = z(1 - alpha / (2 * (arms.length - 1)));
  const mean = goal !== "Widget opt-in";
  if (!c || arms.length < 2 || delta <= 0 || (mean ? !plan.variance : q >= 1) || (goal === "Retention" && q > 7))
    throw Error("Invalid sample plan");
  let total = 0;
  for (const [key, weight] of arms) {
    if (key === plan.control) continue;
    const t = weight / 100;
    const pooled = (c * p + t * q) / (c + t);
    const nullVariance = mean ? plan.variance! * (1/c + 1/t) : pooled * (1-pooled) * (1/c + 1/t);
    const altVariance = mean ? nullVariance : p * (1-p) / c + q * (1-q) / t;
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
export function meanContrast(arms: { n: number; variance: number }[], difference: number) {
  const terms = arms.map(a => a.variance / a.n);
  const sum = terms.reduce((a,b) => a+b, 0);
  const df = sum ** 2 / terms.reduce((v,t,i) => v + t ** 2 / (arms[i].n - 1), 0);
  return sum > 0 ? 2 * jStat.studentt.cdf(-Math.abs(difference) / Math.sqrt(sum), df) : 1;
}

const followUp = { APPU: 8, Retention: 7, "Widget opt-in": 7 };

// Forecast only the time to a complete sample. Outcome values never enter this
// calculation. Every arm must fill, even if another arm is far past its quota.
function forecast(run: LabRun, samples: (ArmResult | undefined)[], targets: Record<string, number>,
  firstAt: number, asOf: number, imbalance: boolean) {
  const unknown = { estimatedDaysRemaining: null, estimatedCompletionAt: null, dailyExposures: null, trafficDays: null };
  const elapsed = (asOf - firstAt) / day;
  if (!run.launched || run.analyzed || imbalance || !Number.isFinite(elapsed) || elapsed < 1) return unknown;
  const trafficDays = Math.min(7, elapsed);
  const window = followUp[run.goal];
  let days = 0;
  let dailyExposures = 0;
  for (const arm of samples) {
    if (!arm?.recent || arm.recent.length !== 7) return unknown;
    const rate = arm.recent[6] / trafficDays;
    dailyExposures += rate;
    const target = targets[arm.variant];
    if (arm.eligible >= target) continue;
    if (arm.users < target) {
      if (!rate) return unknown;
      days = Math.max(days, Math.ceil((target - arm.users) / rate) + window);
    } else {
      // All needed people are already enrolled. Count when their remaining
      // follow-up will finish, even if enrollment has since stopped.
      let wait = 1;
      while (wait < window && arm.users - arm.recent[window - wait - 1] < target) wait++;
      days = Math.max(days, wait);
    }
  }
  const end = new Date(asOf + days * day);
  if (!Number.isFinite(end.getTime())) return unknown;
  return { estimatedDaysRemaining: days, estimatedCompletionAt: end.toISOString(), dailyExposures, trafficDays };
}

export function assess(run: LabRun, rows: ArmResult[], asOf: number): LabReadiness {
  const plan = run.plan!;
  const targets = sampleTargets(run);
  const confidenceLevel = confidenceFor(run);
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
  const mean = run.goal !== "Widget opt-in";
  const firstAt = Math.min(...samples.map(r => r?.firstAt ?? Infinity));
  const waitingForWeek = run.goal !== "Retention" && !!run.launched && Number.isFinite(firstAt) && asOf < firstAt + 7 * day;
  const dataHold = !run.launched || !Number.isFinite(firstAt) ? "Waiting for a recorded first exposure."
    : waitingForWeek ? "Wait for seven full days after first exposure."
    : imbalance ? "Unexpected traffic split. Check assignment and tracking."
    : run.goal === "Retention" && asOf < firstAt + 7 * day ? "Collecting first-week activity."
    : run.goal === "Retention" && samples.some(r => r?.eligible && !r.retention) ? "Missing active-day data."
    : run.goal === "APPU" && samples.some(r => r?.eligible && r.proceeds == null) ? "Missing D8 proceeds."
    : null;
  const hasOutcomes = (r: ArmResult | undefined): r is ArmResult => !!r && r.successes >= 10 &&
    (mean ? Number.isFinite(r.variance) && r.variance! > 0 : r.eligible-r.successes >= 10);
  const hold = dataHold ?? (credited < required ? "Waiting for every variant to reach its target."
    : !samples.every(hasOutcomes) ? "Too few outcomes to estimate uncertainty." : null);

  // The curve is descriptive. Only the fixed-sample test below can report significance.
  const previews: Record<string, LiftPreview> = {};
  const comparisons: Comparison[] = [];
  const a = samples[keys.indexOf(plan.control)];
  if (!dataHold && hasOutcomes(a) && a.eligible >= 20) {
    const value = (row: ArmResult) => (run.goal === "Retention" ? row.retention!.activeDays
      : run.goal === "APPU" ? row.proceeds! : row.successes) / row.eligible;
    const meanVariance = (row: ArmResult) => mean ? row.variance! / row.eligible
      : value(row) * (1 - value(row)) / row.eligible;
    for (const b of samples) {
      if (!hasOutcomes(b) || b === a || b.eligible < 20) continue;
      const difference = value(b) - value(a);
      previews[b.variant] = { difference, standardError: Math.sqrt(meanVariance(a) + meanVariance(b)) };
      if (hold) continue;
      const p = mean ? meanContrast([a,b].map(r => ({n:r.eligible,variance:r.variance!})), difference)
        : twoSidedRateP(a.eligible,a.successes,b.eligible,b.successes);
      const adjustedP = Math.min(1, p * (keys.length - 1));
      comparisons.push({variant:b.variant, difference, adjustedP, significant:meetsThreshold(adjustedP, confidenceLevel)});
    }
  }
  return { targets, comparisons, previews, hold, waitingForWeek, observed, credited, required, remaining: required-credited,
    progress: credited / required, status: credited < required ? "collecting" : "inconclusive",
    minimumDetectableEffect: plan.relativeMde, confidenceLevel, power,
    ...forecast(run, samples, targets, firstAt, asOf, imbalance), reason: null };
}

export function releaseProgress(runs: LabRun[], rows: ArmResult[], now = Date.now()): Progress {
  return Object.fromEntries(runs.filter(r => r.plan && r.launched).map(run => [run.id, assess(run, rows, now)]));
}

export function proceedsRows(runs: LabRun[], app: {
  yearlyPriceComparison: MobileAppAnalytics["yearlyPriceComparison"];
  versyPaywallComparison?: Pick<NonNullable<MobileAppAnalytics["versyPaywallComparison"]>, "noteExperiment"> | null;
}): ArmResult[] {
  const prices = app.yearlyPriceComparison;
  return runs.flatMap(run => {
    if (run.report !== "pricing" && run.report !== "paywalls") return [];
    const comparison = run.report === "paywalls" ? app.versyPaywallComparison?.noteExperiment?.overall
      : run.id.includes("_recovery_") ? prices?.recovery
      : run.platform === "ios" ? prices?.annualByExperiment?.[run.id] : prices?.current;
    if (!comparison || comparison.status === "unavailable") return [];
    return comparison.rows.map(row => {
      const metric = row.conversions?.global;
      return { ...metric?.labRates, experiment:run.id, variant:row.version, firstAt:row.run?.firstAt, recent:row.run?.recent, users:row.installs, eligible:metric?.day8?.users ?? 0,
        day8:metric?.day8 && metric.day8Paid != null ? {users:metric.day8.users,paid:metric.day8Paid} : undefined,
        successes:metric?.day8Paid ?? 0, proceeds:metric?.day8?.proceeds ?? null, variance:metric?.day8Variance ?? null };
    });
  });
}
