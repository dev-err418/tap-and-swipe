export type ExperimentRun = {
  firstAt: number;
  asOf: number;
};

export function observedExperimentRun(times: Iterable<number>, asOf: number): ExperimentRun | undefined {
  let firstAt = Infinity;
  for (const time of times) {
    if (!Number.isFinite(time) || time <= 0 || time > asOf) continue;
    firstAt = Math.min(firstAt, time);
  }
  return Number.isFinite(firstAt) ? { firstAt, asOf } : undefined;
}
