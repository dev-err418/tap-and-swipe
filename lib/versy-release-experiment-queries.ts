import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { querySuperwall } from "./mobile-app-analytics";
import type { PaywallAttribute } from "./native-paywall-analytics";
import { observedExperimentRun, type ExperimentRun } from "./experiment-run";
import { VERSY_VERSO_EXPERIMENT, VERSY_VERSO_ROUTES, VERSY_WIDGET_LEARN_EXPERIMENT, VERSY_WIDGET_LEARN_VARIANT } from "./versy-onboarding-routes";
import { parseVersyReleaseAssignment, versyReleaseAttribute } from "./versy-release-assignment";
import {
  loadVersyReleaseAttributes, quoteVersyAttribute as quote,
  VERSY_IOS_APPLICATION as APPLICATION, VERSY_ORGANIZATION as ORGANIZATION,
} from "./versy-release-attributes";
import {
  buildVersyReleaseReport, RELEASE_EXPERIMENT_DAY, RELEASE_EXPERIMENT_HORIZON,
  VERSY_PAYWALL_ACCESS_EXPERIMENT, VERSY_RELEASE_EXPERIMENTS,
  type ReleaseExposure, type ReleaseTransaction, type VersyReleaseReport,
} from "./versy-release-experiments";

const START = Date.parse("2026-12-06T00:00:00+01:00");
const PAGE_SIZE = 1_000;

export async function getVersyIOSJourneyRuns(): Promise<Readonly<Record<string, ExperimentRun | undefined>>> {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) return {};
  return analyticsSnapshot(`versy-ios-journey-runs:superwall:${VERSY_VERSO_EXPERIMENT}`, async () => {
    const asOf = Date.now();
    const rows = await querySuperwall<{ route: string; firstAt: number | string }>(`
      SELECT journey.route AS route, min(journey.assignedAt) AS firstAt
      FROM (
        SELECT appUserId, JSONExtractString(value, 'variant') AS route, JSONExtractFloat(value, 'assignedAt') AS assignedAt
        FROM sw.user_attributes_rep FINAL
        WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
          AND key IN ('gp1_a_versy_onboarding_outcomes_v1', 'gp1_a_versy_onboarding_outcomes_v3')
          AND JSONExtractString(value, 'environment') = 'production' AND assignedAt > 0 AND assignedAt < ${asOf}
      ) AS journey LEFT JOIN (
        SELECT appUserId, value FROM sw.user_attributes_rep FINAL
        WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
          AND key = 'onboarding_experiment_id' AND value IN ('${VERSY_VERSO_EXPERIMENT}', '${VERSY_WIDGET_LEARN_EXPERIMENT}')
      ) AS active ON journey.appUserId = active.appUserId
      WHERE journey.route IN ('scroll_the_bible', 'scroll_the_bible_animations', 'scroll_the_bible_videos')
        OR journey.route = '${VERSY_WIDGET_LEARN_VARIANT}'
        OR (active.value = '${VERSY_VERSO_EXPERIMENT}'
          AND journey.route IN (${VERSY_VERSO_ROUTES.map(({ key }) => quote(key)).join(", ")}))
      GROUP BY route FORMAT JSON
    `, ORGANIZATION, key);
    return Object.fromEntries(rows.map(({ route, firstAt }) => [route, observedExperimentRun([Number(firstAt)], asOf)]));
  }, { maxAgeMs: 30 * 60_000 }).catch((error: unknown) => {
    console.warn("tap_and_swipe.versy_journey_run_dates_failed", { error: error instanceof Error ? error.message : String(error) });
    return {};
  });
}

export async function getVersyReleaseReport(): Promise<VersyReleaseReport> {
  const superwall = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!superwall) {
    const asOf = Date.now();
    return { ...buildVersyReleaseReport([], null, asOf), status: "setup_required" };
  }
  return analyticsSnapshot("versy-release-experiments:superwall:d8-v4", async () => {
    const asOf = Date.now();
    try {
      const exposures = await loadExposures(asOf, superwall);
      const transactions = await loadVersyExposureTransactions(exposures, asOf, superwall).catch(() => null);
      const purchaseAttributes = transactions && await loadSoftPurchaseAttributes(exposures, transactions, superwall)
        .catch((error: unknown) => {
          console.error("tap_and_swipe.versy_soft_upgrade_attribution_failed", { error: error instanceof Error ? error.message : String(error) });
          return null;
        });
      return buildVersyReleaseReport(exposures, transactions, asOf, purchaseAttributes);
    } catch (error) {
      console.error("tap_and_swipe.versy_release_experiments_failed", { error: error instanceof Error ? error.message : String(error) });
      return { ...buildVersyReleaseReport([], null, asOf), status: "unavailable" };
    }
  }, { maxAgeMs: 120_000 });
}

async function loadExposures(asOf: number, key: string): Promise<ReleaseExposure[]> {
  const [records, legacy] = await Promise.all([
    loadVersyReleaseAttributes(VERSY_RELEASE_EXPERIMENTS.map(({ id }) => versyReleaseAttribute(id)), key),
    loadLegacyPaywallExposures(asOf, key),
  ]);
  const exposures = VERSY_RELEASE_EXPERIMENTS.flatMap(({ id, variants }) => {
    const variantIds = variants.map(({ id }) => id);
    return records.flatMap((row): ReleaseExposure[] => {
      const assignment = parseVersyReleaseAssignment(row, id, variantIds, START, asOf);
      if (!assignment) return [];
      const { user, variant, enrolledAt, sessions, firstSessionAt } = assignment;
      const end = Math.min(asOf, enrolledAt + RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY);
      const countedFrom = typeof firstSessionAt === "number" && firstSessionAt >= enrolledAt && firstSessionAt < end
        && typeof sessions === "number" && Number.isSafeInteger(sessions) && sessions > 0 ? Math.trunc(firstSessionAt) : null;
      return [{ user, experiment: id, variant, enrolledAt, sessions: countedFrom === null ? 0 : Number(sessions), sessionsFrom: countedFrom }];
    });
  });
  const published = new Set(exposures.filter(({ experiment }) => experiment === VERSY_PAYWALL_ACCESS_EXPERIMENT).map(({ user }) => user));
  return exposures.concat(legacy.filter(({ user }) => !published.has(user)));
}

// 1.4.0 and 1.4.1 already saved the Access arm and first native Widget paywall view.
// A mutable attribute's upload time cannot stand in for the view timestamp.
async function loadLegacyPaywallExposures(asOf: number, key: string): Promise<ReleaseExposure[]> {
  const results: ReleaseExposure[] = [];
  let cursor = "";
  for (;;) {
    const rows: { user: string; variant: string; enrolledAt: number | string }[] = await querySuperwall(`
      SELECT access.appUserId AS user, if(access.variant = 'dismissible', 'soft', 'hard') AS variant,
        floor(views.enrolledAt) AS enrolledAt
      FROM (
        SELECT appUserId, anyIf(value, key = 'onboarding_paywall_access_variant') AS variant
        FROM sw.user_attributes_rep FINAL
        WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
          AND appUserId > ${quote(cursor)} AND key IN ('onboarding_paywall_assignment_experiment_id', 'onboarding_paywall_access_variant')
        GROUP BY appUserId
        HAVING countIf(key = 'onboarding_paywall_assignment_experiment_id' AND value = '${VERSY_PAYWALL_ACCESS_EXPERIMENT}') > 0
          AND variant IN ('hard', 'dismissible')
      ) AS access INNER JOIN (
        SELECT appUserId, min(JSONExtractFloat(value, 'viewedAt')) AS enrolledAt
        FROM sw.user_attributes_rep FINAL
        WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
          AND appUserId > ${quote(cursor)} AND key IN (
            'gp1_p_versy_onboarding_outcomes_v3__onboarding_bible_widget',
            'gp1_p_versy_onboarding_outcomes_v3__onboarding_bible_widget_shorter',
            'gp1_p_versy_onboarding_outcomes_v3__onboarding_verso',
            'gp1_p_versy_onboarding_outcomes_v1__onboarding_bible_widget',
            'gp1_p_versy_onboarding_outcomes_v1__onboarding_bible_widget_shorter')
          AND JSONExtractString(value, 'environment') = 'production'
          AND JSONExtractFloat(value, 'viewedAt') >= ${START} AND JSONExtractFloat(value, 'viewedAt') < ${asOf}
        GROUP BY appUserId
      ) AS views ON views.appUserId = access.appUserId
      ORDER BY user LIMIT ${PAGE_SIZE} FORMAT JSON
    `, ORGANIZATION, key);
    results.push(...rows.map(({ user, variant, enrolledAt }) => ({
      user, experiment: VERSY_PAYWALL_ACCESS_EXPERIMENT, variant, enrolledAt: Number(enrolledAt), sessions: 0, sessionsFrom: null,
    })));
    if (results.length > 40_000) throw new Error("Legacy Versy access cohort exceeds the reporting limit");
    if (rows.length < PAGE_SIZE) return results;
    const next = rows.at(-1)!.user;
    if (!next || next === cursor) throw new Error("Legacy Versy access pagination stalled");
    cursor = next;
  }
}

type StoreRow = {
  appUserId: string | null;
  originalTransactionId: string;
  transactionId: string;
  at: string | number;
  paidAt: string | number;
  revision: string | number;
  isRefund: string | number;
  name: string;
  trial: string | number;
  proceeds: string | number | null;
};

export async function loadVersyExposureTransactions(exposures: { user: string; enrolledAt: number }[], asOf: number, key: string): Promise<ReleaseTransaction[]> {
  if (!exposures.length) return [];
  const users = [...new Set(exposures.map(({ user }) => user))];
  const start = exposures.reduce((first, exposure) => Math.min(first, exposure.enrolledAt), asOf);
  const end = exposures.reduce((last, exposure) =>
    Math.max(last, Math.min(asOf, exposure.enrolledAt + RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY)), start);
  const query = async (clause: string) => {
    const rows = await querySuperwall<StoreRow>(`
      SELECT appUserId, originalTransactionId, transactionId, name,
        toUnixTimestamp64Milli(ts) AS at, toUnixTimestamp64Milli(purchasedAt) AS paidAt,
        toUnixTimestamp64Milli(attributionTs) AS revision,
        isRefund, lower(ifNull(periodType, '')) = 'trial' AS trial, proceeds
      FROM open_revenue.attributed_events_by_ts_rep FINAL
      WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isFamilyShare = 0 AND source = 'integration'
        AND ts >= fromUnixTimestamp64Milli(${start}) AND ts < fromUnixTimestamp64Milli(${end}) AND ts < now()
        AND ${clause}
      LIMIT 10001 FORMAT JSON
    `, ORGANIZATION, key);
    if (rows.length > 10_000) throw new Error("Release experiment transactions exceed the reporting limit");
    return rows.map((row): ReleaseTransaction => ({
      appUserId: row.appUserId, originalTransactionId: row.originalTransactionId, transactionId: row.transactionId,
      name: row.name, at: Number(row.at), purchasedAt: Number(row.paidAt), revision: Number(row.revision), refund: Number(row.isRefund) === 1,
      trial: Number(row.trial) === 1, proceeds: row.proceeds == null || row.proceeds === "" ? null : Number(row.proceeds),
    }));
  };

  const transactions: ReleaseTransaction[] = [];
  for (let offset = 0; offset < users.length; offset += PAGE_SIZE) {
    const identities = users.slice(offset, offset + PAGE_SIZE).map(quote).join(", ");
    transactions.push(...await query(`appUserId IN (${identities}) AND isRefund = 0
      AND name IN ('initial_purchase', 'renewal', 'non_renewing_purchase')`));
  }
  const chains = [...new Set(transactions.map(({ originalTransactionId }) => originalTransactionId).filter(Boolean))];
  for (let offset = 0; offset < chains.length; offset += PAGE_SIZE) {
    const identities = chains.slice(offset, offset + PAGE_SIZE).map(quote).join(", ");
    transactions.push(...await query(`originalTransactionId IN (${identities}) AND isRefund = 1`));
  }
  return transactions;
}


async function loadSoftPurchaseAttributes(
  exposures: ReleaseExposure[],
  transactions: ReleaseTransaction[],
  key: string,
): Promise<PaywallAttribute[]> {
  const softUsers = new Set(exposures.filter(({ experiment, variant }) =>
    experiment === VERSY_PAYWALL_ACCESS_EXPERIMENT && variant === "soft").map(({ user }) => user));
  const keys = [...new Set(transactions.filter(({ appUserId, name, transactionId, refund }) =>
    appUserId && softUsers.has(appUserId) && name === "initial_purchase" && !refund && /^\d{1,30}$/.test(transactionId))
    .map(({ transactionId }) => `gp1_t_${transactionId}`))];
  const attributes: PaywallAttribute[] = [];
  for (let offset = 0; offset < keys.length; offset += PAGE_SIZE) {
    const chunk = keys.slice(offset, offset + PAGE_SIZE);
    const rows = await querySuperwall<PaywallAttribute>(`
      SELECT appUserId, key, value FROM sw.user_attributes_rep FINAL
      WHERE applicationId = ${APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
        AND key IN (${chunk.map(quote).join(", ")})
      LIMIT 10001 FORMAT JSON
    `, ORGANIZATION, key);
    if (rows.length > 10_000) throw new Error("Soft paywall purchase attributes exceed the reporting limit");
    attributes.push(...rows);
  }
  return attributes;
}
