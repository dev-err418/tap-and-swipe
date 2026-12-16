export type ExperimentRun = {
  firstAt: number;
  asOf: number;
  /** Cumulative assignments in the last 1, 2, …, 7 rolling days. */
  recent?: number[];
};

export function observedExperimentRun(times: Iterable<number>, asOf: number): ExperimentRun | undefined {
  let firstAt = Infinity;
  for (const time of times) {
    if (!Number.isFinite(time) || time <= 0 || time > asOf) continue;
    firstAt = Math.min(firstAt, time);
  }
  return Number.isFinite(firstAt) ? { firstAt, asOf } : undefined;
}

/** Keep only aggregate counts for estimating the arrival of mature outcomes. */
export function observedExperimentTraffic(times: number[], asOf: number): ExperimentRun | undefined {
  const run = observedExperimentRun(times, asOf);
  if (!run) return undefined;
  const recent = Array<number>(7).fill(0);
  for (const time of times) {
    const age = Math.floor((asOf - time) / 86_400_000);
    if (age >= 0 && age < recent.length) recent[age]++;
  }
  for (let i = 1; i < recent.length; i++) recent[i] += recent[i - 1];
  return { ...run, recent };
}
