import type { Overlap } from "./versy-lab-overlap";
import { labRuns } from "./versy-lab";
import { sampleTargets, type Progress } from "./versy-lab-readiness";
import type { VersyAnalyticsPlatform } from "./versy-analytics-platform";

export type RetentionMetrics = {
  activeDays: number;
  sessions: number;
  d1: { eligible: number; returned: number };
  d7: { eligible: number; returned: number };
  reading: { eligible: number; days: number };
};

export type ArmResult = {
  retention?: RetentionMetrics;
  day8?: { users: number; paid: number };
  refunds?: { paid: number; refunded: number };
  experiment: string; variant: string; users: number; eligible: number; successes: number;
  proceeds: number | null; variance: number | null;
  firstAt?: number; recent?: number[]; early?: { users: number; direct: number; trials: number };
};
export type LabReport = { pairs?: Overlap[]; progress?: Progress; stale?: boolean; asOf: string; rows: ArmResult[]; status: "ready" | "unavailable" | "setup_required" };

function journeyAssignments(platform: VersyAnalyticsPlatform, app: number, now: number) {
  const experiment = platform === "ios" ? "onboarding_experiment_id" : "onboarding_experiment";
  const clock = platform === "ios"
    ? `arrayMin(arrayMap(t -> t.2, arrayFilter(t -> t.1 = variant, groupArrayIf(tuple(JSONExtractString(value,'variant'), toInt64(JSONExtractFloat(value, 'assignedAt'))), key IN ('gp1_a_versy_onboarding_outcomes_v1','gp1_a_versy_onboarding_outcomes_v3')
       AND JSONExtractString(value, 'environment') = 'production' AND JSONExtractString(value, 'variant') = JSONExtractString(value, 'paywall')
       AND JSONExtractFloat(value, 'assignedAt') > 0))))`
    : "maxIf(toInt64(toFloat64OrZero(value)), key = 'versy_onboarding_enrolled_at')";
  return `SELECT appUserId, 'versy_onboarding_verso_v1' AS experiment,
    anyIf(value, key = 'versy_onboarding_journey_variant') AS variant, ${clock} AS enrolled, 0 AS widget
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ts < now() AND appUserId != ''
      AND key IN ('${experiment}', 'versy_tracking_environment', 'versy_onboarding_journey_schema', 'versy_onboarding_journey_variant',
        'gp1_a_versy_onboarding_outcomes_v1','gp1_a_versy_onboarding_outcomes_v3','versy_onboarding_enrolled_at')
    GROUP BY appUserId
    HAVING countIf(key = '${experiment}' AND value = 'versy_onboarding_verso_v1') > 0
      AND countIf(key = 'versy_tracking_environment' AND value = 'production') > 0
      AND countIf(key = 'versy_onboarding_journey_schema' AND value = '2') > 0
      AND variant IN ('bible_widget','verso','bible_widget_shorter') AND enrolled > 0 AND enrolled < ${now}`;
}

export function labSql(platform: VersyAnalyticsPlatform, now: number, journey = false, combinations = false) {
  const app = platform === "ios" ? 51393 : 58115;
  const runs = labRuns.filter(run => run.platform === platform && !run.report && run.ready);
  const keys = runs.map(run => `'versy_release_${run.id}'`);
  if (!Number.isSafeInteger(now) || !keys.length) throw Error("Invalid report scope");
  const trackWeek = !journey && !combinations && runs.some(run => run.goal === "Retention");
  // The new reading event first appeared on both platforms on Dec 12.
  // Restrict reading averages to full windows on instrumented builds.
  const readingCoverage = trackWeek ? `, enrolled >= toUnixTimestamp64Milli(toDateTime64('2026-12-13 00:00:00',3,'UTC'))
      AND arrayMap(v -> toUInt32OrZero(v), splitByChar('.',JSONExtractString(value,'appVersion')))
        >= ${platform === "ios" ? "[1,4,3]" : "[2,0,0]"} AS readingCovered` : "";
  const release = `SELECT appUserId,
      JSONExtractString(value,'experiment') AS experiment, JSONExtractString(value,'assignment','variant') AS variant,
      JSONExtractInt(value,'assignment','enrolledAt') AS enrolled, JSONExtractInt(value,'assignment','widgetInstalledAt') AS widget${readingCoverage}
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ts < now() AND appUserId != ''
      AND key IN (${keys.join(", ")}) AND key = concat('versy_release_', experiment)
      AND JSONExtractInt(value,'schema') = 1 AND JSONExtractString(value,'environment') = 'production'
      AND enrolled >= toUnixTimestamp64Milli(toDateTime64('2026-12-06 00:00:00',3,'UTC')) AND enrolled < ${now}`;
  const welcome = journeyAssignments(platform, app, now);
  const note = platform === "ios" ? "versy_paywall_note_v1" : "versy_android_paywall_note_v1";
  const price = platform === "ios" ? "versy_yearly_price_3999_4499_v1" : "versy_android_yearly_price_3999_4499_4999_v1";
  const annual = platform === "android" ? `SELECT appUserId, '${price}' AS experiment, JSONExtractString(value,'variant') AS variant,
    JSONExtractInt(value,'assignedAt') AS enrolled, 0 AS widget FROM sw.user_attributes_rep FINAL
    WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ts < now() AND key = 'vp1_${price}'
      AND JSONExtractString(value,'environment') = 'production' AND JSONExtractBool(value,'randomized')
      AND JSONExtractString(value,'experiment') = '${price}' AND JSONExtractString(value,'allocation') = 'equal_thirds'`
    : `SELECT appUserId, '${price}' AS experiment,
        transform(anyIf(value, key = 'yearly_price_product_id'),
          ['com.arthurbuildsstuff.bible.Yearly','com.arthurbuildsstuff.bible.yearly_3999_80.trial3'],['eur_39_99','eur_44_99'],'') AS variant,
        maxIf(toInt64(toFloat64OrZero(value)),key = 'yearly_price_assigned_at') AS enrolled, 0 AS widget FROM sw.user_attributes_rep FINAL
      WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
        AND key IN ('yearly_price_product_id','yearly_price_assigned_at','yearly_price_allocation','yearly_price_experiment_id','yearly_price_retired_4999_assigned_at')
      GROUP BY appUserId HAVING countIf(key = 'yearly_price_experiment_id' AND value = '${price}') > 0
        AND countIf(key = 'yearly_price_allocation' AND value = '50_50') > 0
        AND maxIf(toInt64(toFloat64OrZero(value)), key = 'yearly_price_retired_4999_assigned_at') = 0 AND variant != ''`;
  // A single path per Welcome. A missing downstream exposure remains missing, never a control.
  const paths = `SELECT appUserId, experiment, variant, enrolled, widget,
      arraySort(arrayMap(t -> concat(t.1,'=',t.2),arrayFilter(t -> t.3 BETWEEN enrolled - if(t.1 = '${price}', 60000, 0) AND enrolled + 86400000, exposures))) AS path
    FROM (${welcome}) AS journeys LEFT JOIN (
      SELECT appUserId, groupUniqArray(tuple(experiment,variant,enrolled)) AS exposures FROM (
        ${release}
        UNION ALL
        SELECT appUserId, '${note}' AS experiment, JSONExtractString(value,'variant') AS variant,
          JSONExtractInt(value,'assignedAt') AS enrolled, 0 AS widget FROM sw.user_attributes_rep FINAL
        WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ts < now() AND key = 'vn1_${note}'
          AND JSONExtractString(value,'environment') = 'production' AND JSONExtractBool(value,'randomized')
          AND JSONExtractString(value,'experiment') = '${note}' AND JSONExtractString(value,'allocation') = '50_50'
        UNION ALL
        ${annual}
      ) GROUP BY appUserId
    ) AS downstream USING appUserId WHERE enrolled <= ${now} - 86400000`;
  // Fix one cohort for prospective tests. Later traffic never changes the analysis population.
  const limits = runs.filter(r => r.plan && !r.plan.retrospective).flatMap(r =>
    Object.entries(sampleTargets(r)).map(([key,n]) => `experiment = '${r.id}' AND variant = '${key}', ${n}`));
  const assignments = combinations ? paths : journey ? welcome : !limits.length ? release :
    `SELECT *, row_number() OVER (PARTITION BY experiment, variant ORDER BY enrolled, appUserId)
      <= multiIf(${limits.join(", ")}, 9007199254740991) AS inSample FROM (${release})`;
  const selected = !journey && !combinations && limits.length ? "inSample" : "1";
  const path = combinations ? ", path" : "";
  const recent = combinations ? "" : `[${Array.from({ length: 7 }, (_, i) =>
    `countIf(enrolled > ${now - (i + 1) * 86_400_000})`).join(", ")}] AS recent,`;
  // Session starts use the same event and timestamp deduplication as D1.
  // Count each participant once, including zero-session users from the left join.
  const activity = trackWeek ? `
      groupUniqArrayIf(toUnixTimestamp64Milli(ts), name = 'session_start') AS visits,
      groupUniqArrayIf(toUnixTimestamp64Milli(ts), name = 'versy_reading_day') AS readings`
    : "groupUniqArray(toUnixTimestamp64Milli(ts)) AS visits";
  const eventFilter = trackWeek ? "(name = 'session_start' OR (name = 'versy_reading_day' AND JSONExtractInt(props,'schema') = 1))"
    : "name = 'session_start'";
  const firstWeek = trackWeek ? `
      inPlan AND enrolled <= ${now} - 604800000 AS weekComplete,
      weekComplete AND readingCovered AS readingComplete,
      arrayFilter(t -> t >= enrolled AND t < enrolled + 604800000, visits) AS weekSessions,
      length(arrayDistinct(arrayMap(t -> intDiv(t - enrolled, 86400000), weekSessions))) AS activeCount,
      length(arrayDistinct(arrayMap(t -> intDiv(t - enrolled, 86400000),
        arrayFilter(t -> t >= enrolled AND t < enrolled + 604800000, readings)))) AS readingCount,` : "";
  const weeklyTotals = trackWeek ? `
    sumIf(activeCount, weekComplete) AS activeDays,
    countIf(weekComplete AND activeCount > 0) AS activeUsers,
    if(d7 > 1, varSampStableIf(activeCount, weekComplete), 0) AS activeVariance,
    sumIf(length(weekSessions), weekComplete) AS sessions,
    countIf(readingComplete) AS readingUsers,
    sumIf(readingCount, readingComplete) AS readingDays,
    countIf(mature AND arrayExists(t -> t >= enrolled + 604800000 AND t < enrolled + 691200000, visits)) AS returnedD7,` : "";
  // Deduplicate attribution revisions, then attach renewals and refunds to the original purchase owner.
  // Compute one net total per participant before computing variance, including zeros.
  return `SELECT experiment, variant${path}, count() AS users, min(enrolled) AS firstAt, ${recent}
    countIf(enrolled <= ${now} - 86400000) AS earlyUsers,
    countIf(enrolled <= ${now} - 86400000 AND arrayExists(t -> t.1 >= enrolled AND t.1 < enrolled + 86400000 AND t.3, payments)) AS trials,
    countIf(enrolled <= ${now} - 86400000 AND arrayExists(t -> t.1 >= enrolled AND t.1 < enrolled + 86400000 AND t.4, payments)) AS direct,
    countIf(hasPaid) AS paidToDate,
    countIf(hasPaid AND arrayExists(t -> t.7, assignedPayments)) AS refundedUsers,
    countIf(inPlan AND enrolled <= ${now} - 172800000) AS d1,
    countIf(inPlan AND enrolled <= ${now} - 172800000 AND arrayExists(t -> t >= enrolled + 86400000 AND t < enrolled + 172800000, visits)) AS retained,
    countIf(inPlan AND enrolled <= ${now} - 604800000) AS d7, ${weeklyTotals}
    countIf(inPlan AND enrolled <= ${now} - 604800000 AND widget BETWEEN enrolled AND enrolled + 604800000) AS installed,
    countIf(mature) AS d8, countIf(mature AND arrayExists(t -> t.2 > 0, windowPayments)) AS paid,
    countIf(mature AND arrayExists(t -> t.5, windowPayments)) AS missing,
    sumIf(net, mature) AS proceeds, if(d8 > 1, varSampStableIf(net, mature), 0) AS variance
  FROM (
    SELECT experiment, variant${path}, enrolled, widget, payments, visits, ${selected} AS inPlan, inPlan AND enrolled <= ${now} - 691200000 AS mature, ${firstWeek}
      arrayFilter(t -> t.1 >= enrolled AND t.1 <= ${now} AND t.6 >= enrolled, payments) AS assignedPayments,
      arrayExists(t -> t.2 > 0, assignedPayments) AS hasPaid,
      arrayFilter(t -> t.1 BETWEEN enrolled AND enrolled + 691200000 AND t.6 >= enrolled, payments) AS windowPayments,
      arraySum(t -> t.2, windowPayments) AS net
    FROM (${assignments}) AS assignments
    LEFT JOIN (
      SELECT owner AS appUserId, groupArray(tuple(atMs, amount, trial, upfront, unknownMoney, firstMs, refunded)) AS payments FROM (
        SELECT if(firstOwner = '', userId, firstOwner) AS owner, if(firstPurchase = 0, atMs, firstPurchase) AS firstMs, *,
          argMinIf(userId, atMs, initial) OVER (PARTITION BY chain) AS firstOwner,
          minIf(atMs, initial) OVER (PARTITION BY chain) AS firstPurchase
        FROM (
          SELECT appUserId AS userId, if(empty(originalTransactionId), concat(appUserId, transactionId), originalTransactionId) AS chain,
            if(isRefund = 0 AND ifNull(toUnixTimestamp64Milli(purchasedAt),0) > 0, ifNull(toUnixTimestamp64Milli(purchasedAt),0), toUnixTimestamp64Milli(ts)) AS atMs,
            name = 'initial_purchase' AND isRefund = 0 AS initial,
            initial AND lower(ifNull(periodType,'')) = 'trial' AS trial,
            (initial OR name = 'non_renewing_purchase') AND isRefund = 0 AND NOT trial AND proceeds > 0 AS upfront,
            isRefund = 1 OR ifNull(proceeds,0) < 0 AS refunded,
            isNull(proceeds) AND NOT trial AS unknownMoney,
            if(trial, 0., if(isRefund = 1, -abs(toFloat64(ifNull(proceeds,0))), toFloat64(ifNull(proceeds,0)))) AS amount
          FROM open_revenue.attributed_events_by_ts_rep FINAL
          WHERE applicationId = ${app} AND isSandbox = 0 AND isFamilyShare = 0 AND source = 'integration'
            AND integration = '${platform === "ios" ? "app_store_connect" : "google_play"}'
            AND (name IN ('initial_purchase','renewal','non_renewing_purchase') OR isRefund = 1 OR (name = 'cancellation' AND proceeds < 0))
            AND ts < now()
          ORDER BY attributionTs DESC LIMIT 1 BY chain, if(empty(transactionId), toString(ts), transactionId), isRefund
        )
      ) GROUP BY owner
    ) AS sales USING appUserId
    LEFT JOIN (
      SELECT appUserId, ${activity} FROM sw.events_rep
      WHERE applicationId = ${app} AND isSandbox = 0 AND isDeleted = 0 AND ${eventFilter}
        AND ts >= toDateTime('2026-12-06','UTC') AND ts < now()
      GROUP BY appUserId
    ) AS activity USING appUserId
  ) GROUP BY experiment, variant${path} LIMIT ${combinations ? 10001 : 1001} FORMAT JSON`;
}

export function parseLabRows(rows: Record<string, unknown>[], platform: VersyAnalyticsPlatform): ArmResult[] {
  if (rows.length > 1000) throw Error("Truncated lab report");
  const seen = new Set<string>();
  return rows.map(row => {
    const {experiment, variant} = row;
    const run = labRuns.find(r => r.id === experiment && r.platform === platform);
    if (!run || typeof experiment !== "string" || typeof variant !== "string" || !Object.hasOwn(run.variants, variant)
      || seen.has(experiment + "/" + variant)) throw Error("Invalid lab assignment");
    seen.add(experiment + "/" + variant);
    function count(key: string, limit = Infinity) {
      const n = Number(row[key]);
      if (row[key] == null || !Number.isSafeInteger(n) || n < 0 || n > limit) throw Error("Invalid lab count");
      return n;
    }
    const users = count("users");
    const recent = Array.isArray(row.recent) ? row.recent.map(v => v == null ? NaN : Number(v)) : undefined;
    if (recent && (recent.length !== 7 || recent.some((n, i) =>
      !Number.isSafeInteger(n) || n < (recent[i-1] ?? 0) || n > users))) throw Error("Invalid exposure history");
    const [denominator, outcome] = run.goal === "APPU" ? ["d8","paid"] : run.goal === "Retention" ? ["d7","activeUsers"] : ["d7","installed"];
    const eligible = count(denominator, users), earlyUsers = count("earlyUsers", users);
    const successes = count(outcome, eligible);
    const mature = count("d8", users);
    const day8 = { users:mature, paid:count("paid",mature) };
    const paid = count("paidToDate", users);
    const refunds = { paid, refunded: count("refundedUsers", paid) };
    let retention: RetentionMetrics | undefined;
    if (run.goal === "Retention") {
      const d1 = count("d1", users), d7 = count("d8", eligible), reading = count("readingUsers", eligible);
      const activeDays = count("activeDays", 7 * successes);
      const sessions = count("sessions");
      if (d1 < eligible || activeDays < successes || sessions < activeDays) throw Error("Invalid retention totals");
      retention = { activeDays, sessions, d1: { eligible:d1, returned:count("retained",d1) },
        d7: { eligible:d7, returned:count("returnedD7",d7) },
        reading: { eligible:reading, days:count("readingDays",7*reading) } };
    }
    const validMoney = run.goal === "APPU" && !count("missing", eligible);
    const variance = retention ? row.activeVariance : validMoney ? row.variance : null;
    return { experiment, variant, users, eligible, recent, firstAt: count("firstAt"), successes, retention, refunds, day8,
      proceeds: validMoney && row.proceeds != null && Number.isFinite(Number(row.proceeds)) ? Number(row.proceeds) : null,
      variance: eligible > 1 && variance != null && Number.isFinite(Number(variance)) ? Number(variance) : null,
      early: { users: earlyUsers, direct: count("direct", earlyUsers), trials: count("trials", earlyUsers) } };
  });
}
