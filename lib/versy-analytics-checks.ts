import plan from "../content/versy/analytics-checks.json";

const lisbonDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" });
const lisbonOffset = new Intl.DateTimeFormat("en", { timeZone: "Europe/Lisbon", timeZoneName: "longOffset" });
type AnalyticsCheck = { id: string; title: string; action: string; checkAt: string; repeat?: string };

export function getVersyAnalyticsChecks(asOf: number) {
  const { currentDecision, checks, dailyMetaRoas } = plan;
  const parts = Object.fromEntries(lisbonDay.formatToParts(asOf).map(part => [part.type, part.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const day = today < dailyMetaRoas.startsOn ? dailyMetaRoas.startsOn : today;
  const wallTime = `${day}T${dailyMetaRoas.time}:00`;
  const offset = lisbonOffset.formatToParts(Date.parse(wallTime + "Z"))
    .find(part => part.type === "timeZoneName")?.value.replace(/^GMT/, "") || "Z";
  const daily: AnalyticsCheck = {
    id: `meta-roas-daily-${day}`,
    title: dailyMetaRoas.title,
    action: dailyMetaRoas.action,
    checkAt: new Date(wallTime + offset).toISOString(),
    repeat: `Daily at ${dailyMetaRoas.time} Lisbon`,
  };
  const scheduled: AnalyticsCheck[] = [...checks, daily];
  return { currentDecision, checks: scheduled.sort((a, b) => a.checkAt.localeCompare(b.checkAt)) };
}
