type Chart = "funnels" | "retention";
type Step = { count: number };
type Cohort = { size: number; returned: (number | null)[] };
type ChartResponse = {
  as_of: string; from: string; to: string; counted_by: string;
  groups?: { steps: Step[] }[]; cohorts?: Cohort[];
};

export type Activation = {
  status: "ready" | "unavailable";
  funnel?: { from: string; to: string; started: number; completed: number; read: number };
  retention?: { from: string; to: string; day1: ReturnCounts; day7: ReturnCounts };
};
type ReturnCounts = { eligible: number; readers: number };

const custom = (name: string) => ({ event: { group: "custom", name }, filters: [] });
const completed = custom("versy_onboarding_completed");
const read = custom("versy_reading_day");

function checkCount(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid chart count");
  return value;
}

// Index 0 is the onboarding day. Superwall returns null until day N has elapsed.
export function readingReturns(cohorts: Cohort[], day: 1 | 7): ReturnCounts {
  const result = { eligible: 0, readers: 0 };
  for (const cohort of cohorts) {
    const returned = cohort.returned[day];
    if (returned == null) continue;
    result.eligible += checkCount(cohort.size);
    result.readers += checkCount(returned);
  }
  return result;
}

export async function fetchActivationChart(chart: Chart, key: string): Promise<Activation> {
  const options = chart === "funnels"
    ? { range_days: 30, steps: [custom("versy_onboarding_started"), completed, read], order: "in_order", window: "7d" }
    : { periods: 30, interval: "day", start: completed, return: read, rule: "on", cohort_filters: [], exclude_incomplete: true };
  const response = await fetch(`https://api.superwall.com/v2/charts/product-analytics/${chart}`, {
    method: "POST", cache: "no-store", signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ application_id: 51393, environment: "production", ...options }),
  });
  if (!response.ok) throw new Error(`Superwall ${chart} returned HTTP ${response.status}`);
  const data = await response.json() as ChartResponse;
  const { from, to } = data;
  if (data.counted_by !== "users" || !(Date.parse(from) < Date.parse(to))) throw new Error("Invalid chart scope");
  if (chart === "funnels") {
    const steps = data.groups?.[0]?.steps;
    if (steps?.length !== 3) throw new Error("Incomplete onboarding funnel");
    const [started, finished, readers] = steps.map((step) => checkCount(step.count));
    return { status: "ready", funnel: { from, to, started, completed: finished, read: readers } };
  }
  if (!Array.isArray(data.cohorts)) throw new Error("Incomplete retention report");
  return { status: "ready", retention: { from, to, day1: readingReturns(data.cohorts, 1), day7: readingReturns(data.cohorts, 7) } };
}
