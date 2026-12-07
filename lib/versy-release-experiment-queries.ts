import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { querySuperwall } from "./mobile-app-analytics";
import type { PaywallAttribute } from "./native-paywall-analytics";
import { versyClientEvents } from "./versy-analytics-platform";
import { queryPostHog } from "./versy-product-queries";
import {
  buildVersyReleaseReport, RELEASE_EXPERIMENT_DAY, RELEASE_EXPERIMENT_HORIZON,
  VERSY_PAYWALL_ACCESS_EXPERIMENT, VERSY_RELEASE_EXPERIMENTS, VERSY_RELEASE_VERSION,
  type ReleaseExposure, type ReleaseTransaction, type VersyReleaseReport,
} from "./versy-release-experiments";

const ORGANIZATION = 25476;
const APPLICATION = 51393;
const START = Date.parse("2026-12-06T00:00:00+01:00");
const PAGE_SIZE = 1_000;
const LIMIT = 40_000;

function quote(value: string) {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

function epochMillis(property: "enrolled_at_ms" | "session_at_ms") {
  const value = `properties.${property}`;
  // PostHog can type epoch-millisecond properties as DateTime64 in HogQL.
  return `coalesce(toInt64OrNull(toString(${value})), toUnixTimestamp64Milli(toDateTime64(${value}, 3, 'UTC')))`;
}

export async function getVersyReleaseReport(): Promise<VersyReleaseReport> {
  const project = process.env.POSTHOG_VERSY_PROJECT_ID?.trim();
  const posthog = process.env.POSTHOG_VERSY_READ_KEY?.trim();
  const superwall = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!project || !/^\d+$/.test(project) || !posthog || !superwall) {
    const asOf = Date.now();
    return { ...buildVersyReleaseReport([], null, asOf), status: "setup_required" };
  }
  return analyticsSnapshot(`versy-release-experiments:${VERSY_RELEASE_VERSION}:${VERSY_RELEASE_EXPERIMENTS.length}:soft-upgrade-placements`, async () => {
    const asOf = Date.now();
    try {
      const exposures = await loadExposures(asOf, project, posthog);
      const transactions = await loadTransactions(exposures, asOf, superwall).catch(() => null);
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

async function loadExposures(asOf: number, project: string, key: string): Promise<ReleaseExposure[]> {
  const experiments = VERSY_RELEASE_EXPERIMENTS.map(({ id }) => quote(id)).join(", ");
  const sessionAt = epochMillis("session_at_ms");
  const exposures: ReleaseExposure[] = [];
  let cursor: string | undefined;
  for (;;) {
    const rows = await queryPostHog(`
      SELECT userId, groupArray(tuple(experimentId, variantId, enrolledAt, sessions))
      FROM (
        SELECT distinct_id AS userId,
          toString(properties.experiment_id) AS experimentId,
          toString(properties.variant) AS variantId,
          ${epochMillis("enrolled_at_ms")} AS enrolledAt,
          uniqExactIf(toString(properties.experiment_session_id),
            ${sessionAt} >= enrolledAt
            AND ${sessionAt} < least(${asOf}, enrolledAt + ${RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY})
            AND notEmpty(toString(properties.experiment_session_id))) AS sessions
        FROM events
        WHERE timestamp >= fromUnixTimestamp64Milli(${START}) AND timestamp < now()
          AND ${versyClientEvents("ios")}
          AND event = 'versy_release_experiment_session'
          AND properties.enrollment_version = '${VERSY_RELEASE_VERSION}'
          AND properties.experiment_id IN (${experiments})
          AND enrolledAt >= ${START} AND enrolledAt < ${asOf}
          AND notEmpty(distinct_id) ${cursor ? `AND distinct_id > ${quote(cursor)}` : ""}
        GROUP BY userId, experimentId, variantId, enrolledAt
      )
      GROUP BY userId ORDER BY userId LIMIT ${PAGE_SIZE}
    `, project, key);
    for (const [user, assignments] of rows) {
      if (typeof user !== "string" || !user || !Array.isArray(assignments)) throw new Error("Invalid release experiment cohort");
      for (const [experiment, variant, enrolledAt, sessions] of assignments) {
        exposures.push({ user, experiment: String(experiment), variant: String(variant), enrolledAt: Number(enrolledAt), sessions: Number(sessions) });
      }
    }
    if (exposures.length > LIMIT) throw new Error("Release experiment cohort exceeds the reporting limit");
    if (rows.length < PAGE_SIZE) return exposures;
    const next = rows.at(-1)?.[0];
    if (typeof next !== "string" || next === cursor) throw new Error("Release experiment cohort pagination stalled");
    cursor = next;
  }
}

type StoreRow = {
  appUserId: string | null;
  originalTransactionId: string;
  transactionId: string;
  at: string | number;
  revision: string | number;
  isRefund: string | number;
  name: string;
  trial: string | number;
  proceeds: string | number | null;
};

async function loadTransactions(exposures: ReleaseExposure[], asOf: number, key: string): Promise<ReleaseTransaction[]> {
  if (!exposures.length) return [];
  const users = [...new Set(exposures.map(({ user }) => user))];
  const start = exposures.reduce((first, exposure) => Math.min(first, exposure.enrolledAt), asOf);
  const end = exposures.reduce((last, exposure) =>
    Math.max(last, Math.min(asOf, exposure.enrolledAt + RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY)), start);
  const query = async (clause: string) => {
    const rows = await querySuperwall<StoreRow>(`
      SELECT appUserId, originalTransactionId, transactionId, name,
        toUnixTimestamp64Milli(ts) AS at, toUnixTimestamp64Milli(attributionTs) AS revision,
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
      name: row.name, at: Number(row.at), revision: Number(row.revision), refund: Number(row.isRefund) === 1,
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
