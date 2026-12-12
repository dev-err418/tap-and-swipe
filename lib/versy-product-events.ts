import { appAnalyticsPeriodRange, parisDatetimeLocalValue, parisDatetimeToDate } from "./app-analytics-time";

type Period = Parameters<typeof appAnalyticsPeriodRange>[0];

export type VersyActivity = {
  status: "ready" | "unavailable";
  windowStart: string;
  windowEnd: string;
  days: { date: string; active: number; home: number; reading: number; saved: number;
    plans: number; widgets: number; notifications: number; completed: number; instrumented: number }[];
  placements: { placement: string; viewers: number; checkouts: number; upgrades: number; trials: number; instrumented: number }[];
};

export function activityWindow(period: Period, now = new Date()) {
  const { since, before } = appAnalyticsPeriodRange(period, now);
  const localToday = parisDatetimeLocalValue(now).slice(0, 10);
  const firstDay = new Date(Date.parse(localToday + "T00:00:00Z") - 6 * 86400000).toISOString().slice(0, 10);
  const start = Math.max(since.getTime(), parisDatetimeToDate(firstDay + "T00:00").getTime(), now.getTime() - 167 * 3600000);
  return { windowStart: new Date(start).toISOString(), windowEnd: before.toISOString() };
}

// The native ledger holds first views and verified purchases indefinitely. A
// first view can be repeated in product events, so deduplicate BEFORE aggregation.
export function activitySql(window: ReturnType<typeof activityWindow>) {
  const start = Date.parse(window.windowStart);
  const end = Date.parse(window.windowEnd);
  if (!(start < end && end - start <= 7 * 86400000)) throw new Error("Invalid product event window");
  return `SELECT
  if(action IN ('view', 'checkout', 'upgrade'), 'placement', 'day') AS kind,
  if(kind = 'placement', placement, toString(toDate(fromUnixTimestamp64Milli(atMs), 'Europe/Paris'))) AS bucket,
  uniqExactIf(appUserId, action IN ('session_start', 'versy_daily_active')) AS active,
  uniqExactIf(appUserId, action = 'versy_daily_active') AS home,
  uniqExactIf(appUserId, action = 'versy_reading_day') AS reading,
  uniqExactIf(appUserId, action = 'versy_verse_saved') AS saved,
  uniqExactIf(appUserId, action = 'versy_plan_day_completed') AS plans,
  uniqExactIf(appUserId, action = 'versy_widget_opened') AS widgets,
  uniqExactIf(appUserId, action = 'versy_notification_opened') AS notifications,
  uniqExactIf(appUserId, action = 'versy_onboarding_completed') AS completed,
  uniqExactIf(appUserId, isProductEvent) AS instrumented,
  uniqExactIf(appUserId, action = 'view') AS viewers,
  uniqExactIf(appUserId, action = 'checkout') AS checkouts,
  uniqExactIf(appUserId, action = 'upgrade') AS upgrades,
  uniqExactIf(appUserId, action = 'upgrade' AND outcome = 'trial') AS trials
FROM (
  SELECT appUserId, toUnixTimestamp64Milli(ts) AS atMs,
    multiIf(name = 'versy_paywall_viewed', 'view', name = 'versy_checkout_started', 'checkout',
      name = 'versy_upgrade_verified', 'upgrade', name) AS action,
    JSONExtractString(props, 'placement') AS placement, JSONExtractString(props, 'result') AS outcome, name != 'session_start' AS isProductEvent
  FROM sw.events_rep
  WHERE applicationId = 51393 AND isSandbox = 0 AND isDeleted = 0
    AND ts > toStartOfHour(now() - INTERVAL 167 HOUR) AND ts < now()
    AND ts >= fromUnixTimestamp64Milli(${start}) AND ts < fromUnixTimestamp64Milli(${end})
    AND (name = 'session_start' OR (name IN ('versy_daily_active','versy_reading_day','versy_verse_saved',
      'versy_plan_day_completed','versy_widget_opened','versy_notification_opened','versy_onboarding_completed',
      'versy_paywall_viewed','versy_checkout_started','versy_upgrade_verified') AND JSONExtractInt(props, 'schema') = 1))
  UNION ALL
  SELECT appUserId, toInt64(if(startsWith(key, 'gp1_t_'), JSONExtractFloat(value, 'purchasedAt'),
      JSONExtractFloat(value, 'viewedAt'))) AS atMs,
    if(startsWith(key, 'gp1_t_'), 'upgrade', 'view') AS action,
    if(startsWith(key, 'gp1_t_'), JSONExtractString(value, 'context', 'placement'),
      JSONExtractString(value, 'placement')) AS placement, '' AS outcome, 0 AS isProductEvent
  FROM sw.user_attributes_rep FINAL
  WHERE applicationId = 51393 AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
    AND ((startsWith(key, 'gp1_p_') AND JSONExtractString(value, 'environment') = 'production')
      OR (startsWith(key, 'gp1_t_') AND JSONExtractString(value, 'context', 'environment') = 'production'))
)
WHERE atMs >= ${start} AND atMs < ${end} AND appUserId != ''
GROUP BY kind, bucket
ORDER BY kind, upgrades DESC, viewers DESC, bucket DESC
FORMAT JSON`;
}

type Row = Record<string, string | number>;
function count(value: string | number) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid Superwall product count");
  return n;
}

export async function loadVersyActivity(period: Period, query: (sql: string) => Promise<Row[]>, now = new Date()): Promise<VersyActivity> {
  const window = activityWindow(period, now);
  const rows = await query(activitySql(window));
  const result: VersyActivity = { status: "ready", ...window, days: [], placements: [] };
  for (const row of rows) {
    if (row.kind === "day") result.days.push({
      date: String(row.bucket), active: count(row.active), home: count(row.home), reading: count(row.reading),
      saved: count(row.saved), plans: count(row.plans), widgets: count(row.widgets), notifications: count(row.notifications),
      completed: count(row.completed), instrumented: count(row.instrumented),
    });
    if (row.kind === "placement") result.placements.push({
      placement: String(row.bucket || "unattributed"), viewers: count(row.viewers), checkouts: count(row.checkouts),
      upgrades: count(row.upgrades), trials: count(row.trials), instrumented: count(row.instrumented),
    });
  }
  return result;
}
