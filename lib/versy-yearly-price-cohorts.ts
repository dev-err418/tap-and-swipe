import { experimentInstallCohort, EXPERIMENT_MINIMUM_INSTALL_VERSION } from "./app-experiment-cohort";
import { emptyVersionConversions, versionCohortConversions } from "./version-cohort-conversions";
import type { PaywallCohortComparison } from "./glow-paywall-cohort-comparisons";
import { isVersyFixedYearlyPriceAssignment, VERSY_FIXED_YEARLY_PRICE } from "./versy-paywall-policy";
import { androidPriceAssignment, VERSY_ANDROID_RECOVERY_PRICES, VERSY_ANDROID_YEARLY_PRICES } from "./versy-android-experiments";
import { VERSY_ANDROID_INSTALL_VERSION, type VersyAnalyticsPlatform } from "./versy-analytics-platform";
import { observedExperimentRun } from "./experiment-run";

export type VersyYearlyPriceComparison = PaywallCohortComparison & {
  current: PaywallCohortComparison;
  recovery: PaywallCohortComparison;
  rollout: PaywallCohortComparison;
};

// Start a fresh reporting cohort once the corrected localized prices took effect.
// Earlier assignments and installs may have been exposed to the old prices.
export const VERSY_PRICE_TEST_START_ISO = "2026-11-20T00:00:00Z";
export const VERSY_PRICE_TEST_START = Date.parse(VERSY_PRICE_TEST_START_ISO);

export const VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT = "versy_yearly_price_3999_4499_4999_v1";
export const VERSY_CURRENT_YEARLY_PRICES = [
  { key: "eur_39_99", label: "€39.99/year (7d)", productID: "com.arthurbuildsstuff.bible.Yearly" },
  // Historical SKU name; this experiment uses the new price and seven-day offer.
  { key: "eur_44_99", label: "€44.99/year (7d)", productID: "com.arthurbuildsstuff.bible.yearly_3999_80.trial3" },
  { key: "eur_49_99", label: "€49.99/year (7d)", productID: "com.arthurbuildsstuff.bible.yearly_4999" },
] as const;
export const VERSY_RECOVERY_PRICE_EXPERIMENT = "versy_recovery_price_1999_2499_v1";
export const VERSY_RECOVERY_PRICES = [
  { key: "eur_19_99", label: "€19.99/year", productID: "com.arthurbuildsstuff.bible.YearlyDiscount" },
  { key: "eur_24_99", label: "€24.99/year", productID: "com.arthurbuildsstuff.bible.yearly_2999" },
] as const;

export function isVersyCurrentYearlyPriceAssignment(values: Record<string, string> | undefined): boolean {
  return values?.versy_tracking_environment === "production"
    && values.yearly_price_experiment_id === VERSY_CURRENT_YEARLY_PRICE_EXPERIMENT
    && values.yearly_price_allocation === "equal_thirds"
    && VERSY_CURRENT_YEARLY_PRICES.some((price) => price.productID === values.yearly_price_product_id);
}

export function isVersyRecoveryPriceAssignment(values: Record<string, string> | undefined): boolean {
  return values?.versy_tracking_environment === "production"
    && values.recovery_price_experiment_id === VERSY_RECOVERY_PRICE_EXPERIMENT
    && values.recovery_price_allocation === "50_50"
    && VERSY_RECOVERY_PRICES.some((price) => price.productID === values.recovery_price_product_id);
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
] as const;
export const VERSY_RECOVERY_PRICE_ATTRIBUTE_KEYS = [
  "recovery_price_experiment_id", "recovery_price_product_id", "recovery_price_allocation", "recovery_price_assigned_at",
] as const;

/** Saved fresh price assignments, never the purchased product, determine cohort membership. */
export function buildVersyYearlyPriceComparison(
  installs: Parameters<typeof versionCohortConversions>[0],
  events: Parameters<typeof versionCohortConversions>[1],
  attributes: Map<string, Record<string, string>>,
  asOf = Date.now(),
  platform: VersyAnalyticsPlatform = "ios",
): VersyYearlyPriceComparison {
  if (platform === "android") {
    const empty = { status: "empty" as const, rows: [], labels: {}, warnings: [] };
    return { ...empty, rollout: empty,
      current: priceComparison(installs, events, attributes, asOf, undefined, VERSY_ANDROID_YEARLY_PRICES, "yearly_price", VERSY_PRICE_TEST_START, platform),
      recovery: priceComparison(installs, events, attributes, asOf, undefined, VERSY_ANDROID_RECOVERY_PRICES, "recovery_price", VERSY_PRICE_TEST_START, platform),
    };
  }
  return {
    current: priceComparison(installs, events, attributes, asOf, isVersyCurrentYearlyPriceAssignment, VERSY_CURRENT_YEARLY_PRICES, "yearly_price", VERSY_PRICE_TEST_START),
    recovery: priceComparison(installs, events, attributes, asOf, isVersyRecoveryPriceAssignment, VERSY_RECOVERY_PRICES, "recovery_price", VERSY_PRICE_TEST_START),
    ...priceComparison(installs, events, attributes, asOf, isVersyYearlyPriceAssignment, VERSY_YEARLY_PRICES),
    rollout: priceComparison(installs, events, attributes, asOf, isVersyFixedYearlyPriceAssignment, [VERSY_FIXED_YEARLY_PRICE]),
  };
}

function priceComparison(
  installs: Parameters<typeof versionCohortConversions>[0],
  events: Parameters<typeof versionCohortConversions>[1],
  attributes: Map<string, Record<string, string>>, asOf: number,
  assignmentCheck: typeof isVersyYearlyPriceAssignment | undefined,
  prices: readonly { key: string; label: string; productID: string }[],
  attributePrefix: "yearly_price" | "recovery_price" = "yearly_price",
  cohortStart = 0,
  platform: VersyAnalyticsPlatform = "ios",
): PaywallCohortComparison {
  const eligible = experimentInstallCohort(installs, platform === "android" ? VERSY_ANDROID_INSTALL_VERSION : EXPERIMENT_MINIMUM_INSTALL_VERSION.versy, asOf);
  let invalidTimes = 0;
  const enrolled = eligible.flatMap((install) => {
    if (install.installedAt < cohortStart) return [];
    const values = attributes.get(install.appUserId);
    const assignment = platform === "android" ? androidPriceAssignment(values, attributePrefix)
      : values && assignmentCheck?.(values) ? {
        assignedAt: Number(values[`${attributePrefix}_assigned_at`]), productID: values[`${attributePrefix}_product_id`],
      } : null;
    if (!assignment) return [];
    const { assignedAt, productID } = assignment;
    if (!Number.isFinite(assignedAt) || assignedAt <= 0 || assignedAt > asOf) { invalidTimes++; return []; }
    if (assignedAt < cohortStart) return [];
    return [{ install, assignedAt, productID }];
  });
  const rows = prices.map((price) => {
    const members = enrolled.filter((row) => row.productID === price.productID);
    const conversions = versionCohortConversions(members.map(({ install }) => ({ ...install, appVersion: "0" })),
      events, attributes, 0, asOf + 1, asOf, new Map(members.map(({ install, assignedAt }) => [install.appUserId, assignedAt]))).get("0")
      ?? emptyVersionConversions();
    return { version: price.key, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
      run: observedExperimentRun(members.map(({ assignedAt }) => assignedAt), asOf) };
  });
  return {
    status: rows.some((row) => row.installs > 0) ? "ready" : "empty", rows,
    labels: Object.fromEntries(prices.map((price) => [price.key, price.label.includes("/year") ? price.label : price.label.replace(" (", "/year (")])),
    warnings: invalidTimes ? [`${invalidTimes} price assignments have an invalid or missing assignment time and were excluded.`] : [],
  };
}
