import { experimentInstallCohort, EXPERIMENT_MINIMUM_INSTALL_VERSION } from "./app-experiment-cohort";
import { emptyVersionConversions, versionCohortConversions, versionCohortConversionsWithDay8 } from "./version-cohort-conversions";
import type { PaywallCohortComparison } from "./glow-paywall-cohort-comparisons";
import { isVersyFixedYearlyPriceAssignment, VERSY_FIXED_YEARLY_PRICE, VERSY_PRICE_TEST_START, VERSY_REUSED_YEARLY_PRODUCT } from "./versy-paywall-policy";
import { androidPriceAssignment, VERSY_ANDROID_RECOVERY_PRICES, VERSY_ANDROID_YEARLY_PRICES } from "./versy-android-experiments";
import { VERSY_ANDROID_INSTALL_VERSION, type VersyAnalyticsPlatform } from "./versy-analytics-platform";
import { observedExperimentTraffic } from "./experiment-run";

export type VersyYearlyPriceComparison = PaywallCohortComparison & {
  current: PaywallCohortComparison;
  annualByExperiment?: Record<string, PaywallCohortComparison>;
  recovery: PaywallCohortComparison;
  recoveryRollout: PaywallCohortComparison | null;
  rollout: PaywallCohortComparison;
};

export { VERSY_PRICE_TEST_START, VERSY_PRICE_TEST_START_ISO } from "./versy-paywall-policy";

export const VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT = "versy_yearly_price_3999_4499_v1";
export const VERSY_THREE_ARM_YEARLY_PRICE_EXPERIMENT = "versy_yearly_price_3999_4499_4999_v1";
export const VERSY_RETIRED_4999_YEARLY_PRICE =
  { key: "eur_49_99", label: "€49.99/year (7d)", productID: "com.arthurbuildsstuff.bible.yearly_4999" } as const;
export const VERSY_CURRENT_YEARLY_PRICES = [
  { key: "eur_39_99", label: "€39.99/year (7d)", productID: "com.arthurbuildsstuff.bible.Yearly" },
  // Historical SKU name; this experiment uses the new price and seven-day offer.
  { key: "eur_44_99", label: "€44.99/year (7d)", productID: VERSY_REUSED_YEARLY_PRODUCT },
  VERSY_RETIRED_4999_YEARLY_PRICE,
] as const;
export const VERSY_RECOVERY_PRICE_EXPERIMENT = "versy_recovery_price_1999_2499_v1";
export const VERSY_RECOVERY_PRICES = [
  { key: "eur_19_99", label: "€19.99/year", productID: "com.arthurbuildsstuff.bible.YearlyDiscount" },
  { key: "eur_24_99", label: "€24.99/year", productID: "com.arthurbuildsstuff.bible.yearly_2999" },
] as const;
const recoveryRollouts = {
  versy_recovery_price_spain_1999_v3: VERSY_RECOVERY_PRICES[0].productID,
  versy_recovery_price_fixed_2499_v2: VERSY_RECOVERY_PRICES[1].productID,
} as const;

function currentYearlyPriceAssignment(values: PriceAttributes): PriceAssignment | null {
  if (values?.versy_tracking_environment !== "production") return null;
  const { yearly_price_product_id: productID, yearly_price_experiment_id: experiment, yearly_price_allocation: allocation } = values;
  const assignedAt = Number(values.yearly_price_assigned_at);
  if (!VERSY_CURRENT_YEARLY_PRICES.some((price) => price.productID === productID)) return null;
  if (experiment === VERSY_THREE_ARM_YEARLY_PRICE_EXPERIMENT && allocation === "equal_thirds") return { productID, assignedAt };
  if (experiment !== VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT || allocation !== "50_50" || productID === VERSY_RETIRED_4999_YEARLY_PRICE.productID) return null;
  const retiredAssignedAt = Number(values.yearly_price_retired_4999_assigned_at);
  // Keep migrated installs in their original cohort when a new price is assigned.
  if (retiredAssignedAt > 0 && retiredAssignedAt < assignedAt && Number.isFinite(assignedAt)) {
    return { productID: VERSY_RETIRED_4999_YEARLY_PRICE.productID, assignedAt: retiredAssignedAt, retiredAt: assignedAt };
  }
  return { productID, assignedAt };
}

export function isVersyRecoveryPriceAssignment(values: Record<string, string> | undefined): boolean {
  return values?.versy_tracking_environment === "production"
    && values.recovery_price_experiment_id === VERSY_RECOVERY_PRICE_EXPERIMENT
    && values.recovery_price_allocation === "50_50"
    && VERSY_RECOVERY_PRICES.some((price) => price.productID === values.recovery_price_product_id);
}

function recoveryRolloutAssignment(values: PriceAttributes): PriceAssignment | null {
  if (values?.versy_tracking_environment !== "production") return null;
  const { recovery_price_rollout_id: rollout, recovery_price_rollout_product_id: productID } = values;
  if (!Object.hasOwn(recoveryRollouts, rollout) || recoveryRollouts[rollout as keyof typeof recoveryRollouts] !== productID) return null;
  return { productID, assignedAt: Number(values.recovery_price_rollout_assigned_at) };
}

export const VERSY_YEARLY_PRICE_EXPERIMENT = "versy_yearly_price_v3";
export const VERSY_RETIRED_YEARLY_PRICE_EXPERIMENT = "versy_yearly_price_v4";
export const VERSY_YEARLY_PRICES = [
  { key: "yearly_3999_80", label: "$39.99 (7d)", productID: "com.arthurbuildsstuff.bible.yearly_3999_80" },
  { key: "yearly_4999", label: "$49.99 (7d)", productID: "com.arthurbuildsstuff.bible.yearly_4999" },
] as const;

export function isVersyYearlyPriceAssignment(values: Record<string, string> | undefined): boolean {
  if (values?.versy_tracking_environment !== "production") return false;
  const retired = values.yearly_price_experiment_id === VERSY_RETIRED_YEARLY_PRICE_EXPERIMENT;
  // Retain matching seven-day history; retired three-day assignments never enter these rows.
  return (retired || values.yearly_price_experiment_id === VERSY_YEARLY_PRICE_EXPERIMENT)
    && values.yearly_price_allocation === (retired ? "25_25_25_25" : "50_50")
    && VERSY_YEARLY_PRICES.some((price) => price.productID === values.yearly_price_product_id);
}
export const VERSY_YEARLY_PRICE_ATTRIBUTE_KEYS = [
  "yearly_price_experiment_id", "yearly_price_product_id", "yearly_price_allocation", "yearly_price_assigned_at",
  "yearly_price_retired_4999_assigned_at",
] as const;
export const VERSY_RECOVERY_PRICE_ATTRIBUTE_KEYS = [
  "recovery_price_experiment_id", "recovery_price_product_id", "recovery_price_allocation", "recovery_price_assigned_at",
  "recovery_price_rollout_id", "recovery_price_rollout_product_id", "recovery_price_rollout_assigned_at",
] as const;

/** Saved fresh price assignments, never the purchased product, determine cohort membership. */
export function buildVersyYearlyPriceComparison(
  installs: Parameters<typeof versionCohortConversions>[0],
  events: Parameters<typeof versionCohortConversions>[1],
  attributes: Map<string, Record<string, string>>,
  asOf = Date.now(),
  platform: VersyAnalyticsPlatform = "ios",
  splitAnnual = false,
): VersyYearlyPriceComparison {
  if (platform === "android") {
    const empty = { status: "empty" as const, rows: [], labels: {}, warnings: [] };
    return { ...empty, rollout: empty, recoveryRollout: null,
      current: priceComparison(installs, events, attributes, asOf, undefined, VERSY_ANDROID_YEARLY_PRICES, "yearly_price", VERSY_PRICE_TEST_START, platform),
      recovery: priceComparison(installs, events, attributes, asOf, undefined, VERSY_ANDROID_RECOVERY_PRICES, "recovery_price", VERSY_PRICE_TEST_START, platform),
    };
  }
  // The combined report keeps the continuous price series. Lab runs need independent samples.
  const annualByExperiment = splitAnnual ? Object.fromEntries(
    [VERSY_THREE_ARM_YEARLY_PRICE_EXPERIMENT, VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT].map(id => {
      const match = (values: PriceAttributes) => {
        const assignment = currentYearlyPriceAssignment(values);
        if (!assignment || !values) return null;
        const original = assignment.retiredAt != null ? VERSY_THREE_ARM_YEARLY_PRICE_EXPERIMENT : values.yearly_price_experiment_id;
        return original === id ? assignment : null;
      };
      const prices = id === VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT ? VERSY_CURRENT_YEARLY_PRICES.slice(0, 2) : VERSY_CURRENT_YEARLY_PRICES;
      return [id, priceComparison(installs, events, attributes, asOf, match, prices, "yearly_price", VERSY_PRICE_TEST_START)];
    })
  ) : undefined;
  return {
    annualByExperiment,
    current: priceComparison(installs, events, attributes, asOf, currentYearlyPriceAssignment, VERSY_CURRENT_YEARLY_PRICES, "yearly_price", VERSY_PRICE_TEST_START),
    recovery: priceComparison(installs, events, attributes, asOf, scalarPriceAssignment(isVersyRecoveryPriceAssignment, "recovery_price"), VERSY_RECOVERY_PRICES, "recovery_price", VERSY_PRICE_TEST_START),
    recoveryRollout: priceComparison(installs, events, attributes, asOf, recoveryRolloutAssignment, VERSY_RECOVERY_PRICES, "recovery_price", VERSY_PRICE_TEST_START),
    ...priceComparison(installs, events, attributes, asOf, scalarPriceAssignment(isVersyYearlyPriceAssignment), VERSY_YEARLY_PRICES),
    rollout: priceComparison(installs, events, attributes, asOf, scalarPriceAssignment(isVersyFixedYearlyPriceAssignment), [VERSY_FIXED_YEARLY_PRICE]),
  };
}

type PriceAssignment = { assignedAt: number; productID: string; retiredAt?: number };
type PriceAttributes = Record<string, string> | undefined;
type PriceAttributePrefix = "yearly_price" | "recovery_price";
type PriceOutcome = Parameters<typeof versionCohortConversions>[1][number];

function scalarPriceAssignment(check: (values: PriceAttributes) => boolean, prefix: PriceAttributePrefix = "yearly_price") {
  return (values: PriceAttributes): PriceAssignment | null => values && check(values)
    ? { assignedAt: Number(values[`${prefix}_assigned_at`]), productID: values[`${prefix}_product_id`] } : null;
}

function outcomesBeforeReassignment(events: PriceOutcome[], retiredAt: Map<string, number>) {
  if (!retiredAt.size) return events;
  const occurredAt = (event: PriceOutcome) => !event.isRefund && event.purchasedAt != null
    && Number.isFinite(event.purchasedAt) && event.purchasedAt > 0 ? event.purchasedAt : event.eventTs;
  const originalStarts = new Map<string, { at: number; cutoff: number }>();
  for (const event of events) {
    const cutoff = retiredAt.get(event.appUserId);
    if (cutoff == null || event.name !== "initial_purchase" || event.isRefund || !event.originalTransactionId) continue;
    const at = occurredAt(event);
    const previous = originalStarts.get(event.originalTransactionId);
    if (Number.isFinite(at) && (!previous || at < previous.at)) originalStarts.set(event.originalTransactionId, { at, cutoff });
  }
  return events.filter((event) => {
    const original = originalStarts.get(event.originalTransactionId);
    if (original) return original.at < original.cutoff;
    const cutoff = retiredAt.get(event.appUserId);
    return cutoff == null || occurredAt(event) < cutoff;
  });
}

function priceComparison(
  installs: Parameters<typeof versionCohortConversions>[0],
  events: Parameters<typeof versionCohortConversions>[1],
  attributes: Map<string, Record<string, string>>, asOf: number,
  readAssignment: ((values: PriceAttributes) => PriceAssignment | null) | undefined,
  prices: readonly { key: string; label: string; productID: string }[],
  attributePrefix: PriceAttributePrefix = "yearly_price",
  cohortStart = 0,
  platform: VersyAnalyticsPlatform = "ios",
): PaywallCohortComparison {
  const eligible = experimentInstallCohort(installs, platform === "android" ? VERSY_ANDROID_INSTALL_VERSION : EXPERIMENT_MINIMUM_INSTALL_VERSION.versy, asOf);
  let invalidTimes = 0;
  const enrolled = eligible.flatMap((install) => {
    if (install.installedAt < cohortStart) return [];
    const values = attributes.get(install.appUserId);
    const assignment: PriceAssignment | null | undefined = platform === "android"
      ? androidPriceAssignment(values, attributePrefix) : readAssignment?.(values);
    if (!assignment) return [];
    const { assignedAt, productID, retiredAt } = assignment;
    if (!Number.isFinite(assignedAt) || assignedAt <= 0 || assignedAt > asOf) { invalidTimes++; return []; }
    if (assignedAt < cohortStart) return [];
    return [{ install, assignedAt, productID, retiredAt }];
  });
  const rows = prices.map((price) => {
    const members = enrolled.filter((row) => row.productID === price.productID);
    const retiredAt = new Map(members.flatMap((member) => member.retiredAt != null
      ? [[member.install.appUserId, member.retiredAt] as const] : []));
    const calculate = cohortStart === VERSY_PRICE_TEST_START ? versionCohortConversionsWithDay8 : versionCohortConversions;
    const conversions = calculate(members.map(({ install }) => ({ ...install, appVersion: "0" })),
      outcomesBeforeReassignment(events, retiredAt), attributes, 0, asOf + 1, asOf,
      new Map(members.map(({ install, assignedAt }) => [install.appUserId, assignedAt]))).get("0")
      ?? emptyVersionConversions();
    return { version: price.key, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
      run: observedExperimentTraffic(members.map(({ install, assignedAt }) => Math.max(install.installedAt, assignedAt)), asOf) };
  });
  return {
    status: rows.some((row) => row.installs > 0) ? "ready" : "empty", rows,
    labels: Object.fromEntries(prices.map((price) => [price.key, price.label.includes("/year") ? price.label : price.label.replace(" (", "/year (")])),
    warnings: invalidTimes ? [`${invalidTimes} price assignments have an invalid or missing assignment time and were excluded.`] : [],
  };
}
