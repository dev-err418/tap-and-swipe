import { versyClientEvents } from "./versy-analytics-platform";

export const WIDGET_GUIDE_EXPERIMENT = "versy_widget_guide_v1";
export const WIDGET_GUIDE_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;

const START = Date.parse("2026-12-07T00:00:00Z");
const VARIANTS = [
  { id: "legacy_half_phone", label: "Previous · Half-phone animations" },
  { id: "continuous_lock_screen", label: "New · Continuous Lock Screen animation" },
] as const;

type Status = "ready" | "empty" | "setup_required" | "unavailable";

function epochMillis(property: "enrolled_at_ms" | "widget_observed_at_ms") {
  const value = `properties.${property}`;
  return `coalesce(toInt64OrNull(toString(${value})), toUnixTimestamp64Milli(toDateTime64(${value}, 3, 'UTC')))`;
}

export function widgetGuideExperimentQuery(asOf: number) {
  const observedAt = epochMillis("widget_observed_at_ms");
  return `
    SELECT assignedVariant, count(), countIf(installed = 1),
      countIf(enrolledAt <= ${asOf - WIDGET_GUIDE_WINDOW_MS}),
      countIf(installed = 1 AND enrolledAt <= ${asOf - WIDGET_GUIDE_WINDOW_MS}),
      min(enrolledAt)
    FROM (
      SELECT userId, argMin(variant, cohortStart) AS assignedVariant, min(cohortStart) AS enrolledAt,
        argMin(installedInWindow, cohortStart) AS installed
      FROM (
        SELECT distinct_id AS userId, toString(properties.variant) AS variant,
          ${epochMillis("enrolled_at_ms")} AS cohortStart,
          max(if(event = 'versy_widget_guide_installed'
            AND ${observedAt} >= cohortStart
            AND ${observedAt} <= least(${asOf}, cohortStart + ${WIDGET_GUIDE_WINDOW_MS}), 1, 0)) AS installedInWindow,
          countIf(event = 'versy_release_experiment_session') AS exposures
        FROM events
        WHERE timestamp >= fromUnixTimestamp64Milli(${START}) AND timestamp < now()
          AND ${versyClientEvents("ios")}
          AND properties.experiment_id = '${WIDGET_GUIDE_EXPERIMENT}'
          AND event IN ('versy_release_experiment_session', 'versy_widget_guide_installed')
          AND variant IN (${VARIANTS.map(({ id }) => `'${id}'`).join(", ")})
          AND cohortStart >= ${START} AND cohortStart <= ${asOf}
          AND notEmpty(distinct_id)
        GROUP BY userId, variant, cohortStart
        HAVING exposures > 0
      )
      GROUP BY userId
      HAVING uniqExact(variant) = 1
    )
    GROUP BY assignedVariant
  `;
}

export function buildWidgetGuideReport(results: unknown[][], asOf: number, status?: Status) {
  const rows = VARIANTS.map((variant) => {
    const [, exposures = 0, installs = 0, mature = 0, matureInstalls = 0, firstAt = null] =
      results.find(([id]) => id === variant.id) ?? [];
    const users = Number(exposures);
    const installed = Number(installs);
    const matureUsers = Number(mature);
    const matureInstalled = Number(matureInstalls);
    const firstExposure = firstAt == null ? null : Number(firstAt);
    if (![users, installed, matureUsers, matureInstalled].every((n) => Number.isSafeInteger(n) && n >= 0)
      || installed > users || matureUsers > users || matureInstalled > Math.min(matureUsers, installed)
      || (users > 0 && (firstExposure == null || !Number.isFinite(firstExposure) || firstExposure < START || firstExposure > asOf))) {
      throw new Error("Invalid widget guide experiment counts");
    }
    return {
      ...variant, allocation: 50, users, installed, matureUsers, matureInstalled,
      installRateD7: matureUsers ? matureInstalled / matureUsers : null,
      firstExposure: firstExposure == null ? null : new Date(firstExposure).toISOString(),
    };
  });

  return {
    id: WIDGET_GUIDE_EXPERIMENT,
    status: status ?? (rows.some(({ users }) => users > 0) ? "ready" : "empty"),
    asOf: new Date(asOf).toISOString(),
    rows,
  };
}

export type WidgetGuideReport = ReturnType<typeof buildWidgetGuideReport>;
