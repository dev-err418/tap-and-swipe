import { createOfferAccumulator, hasVersyProducts, offerProductResolver, type WithOfferBreakdown } from "./versy-offer-breakdown";
import { VERSY_ANDROID_ATTRIBUTE_KEYS, VERSY_ANDROID_RECOVERY_EXPERIMENT, VERSY_ANDROID_YEARLY_EXPERIMENT } from "./versy-android-experiments";
import { VERSY_ANDROID_INSTALL_VERSION, type VersyAnalyticsPlatform } from "./versy-analytics-platform";
import { buildVersyAndroidJourney } from "./versy-android-journey";
import { VERSY_ONBOARDING_REPORT, VERSY_ONBOARDING_V2_VARIANTS, VERSY_VERSO_ALLOCATION, VERSY_VERSO_EXPERIMENT, VERSY_VERSO_ROUTES, VERSY_WIDGET_LEARN_ALLOCATION, VERSY_WIDGET_LEARN_EXPERIMENT, VERSY_WIDGET_LEARN_ROUTES, VERSY_WIDGET_ONBOARDING_EXPERIMENT, VERSY_WIDGET_ROUTES } from "./versy-onboarding-routes";
import { buildVersyNoteReport, versyNoteExperiment, VERSY_NOTE_ATTRIBUTE } from "./versy-paywall-note";
import { VERSY_SCROLL_ACCESS_ATTRIBUTE, VERSY_SCROLL_ONBOARDING_EXPERIMENT } from "./versy-scroll-paywall-access";
import { buildDailyAppReport } from "./daily-app-report";
import { loadCompleteAttributeRows } from "./analytics-attribute-batches";
import { buildAnalyticsMarkets, marketLanguage, marketCountry, type AnalyticsMarkets } from "./analytics-markets";
import { productionAnalyticsFilter } from "./analytics-production";
import { experimentInstallCohort, experimentMinimumInstallVersion, installVersionPredicateSql } from "./app-experiment-cohort";
import { ACQUISITION_ATTRIBUTE_KEYS, versionCohortConversions, type Day8Proceeds } from "./version-cohort-conversions";
import { analyticsSnapshot, type SnapshotMetadata } from "./analytics-snapshot";
import { installCohortTrialSurvival } from "./install-cohort-trial-survival";
import { onboardingSessionActivity } from "./onboarding-session-activity";
import { versyOnboardingAudience, versyOnboardingPaywallReached } from "./versy-onboarding-analytics";
import { loadJournalPractice } from "./journal-practice-queries";
import type { JournalPracticeReport } from "./journal-practice-analytics";
import { loadGlowOnboardingExperience } from "./glow-onboarding-experience-queries";
import { GLOW_ONBOARDING_KEY, GLOW_ONBOARDING_COPY_KEY, GLOW_ONBOARDING_LEGACY_KEY, type GlowOnboardingReport } from "./glow-onboarding-experience";
import "server-only";
import { buildSousouAnalytics, SOUSOU_ANALYTICS_APP, SOUSOU_ANALYTICS_ATTRIBUTES, type SousouAnalyticsReport } from "./sousou-analytics";
import { glowMatureCountries } from "./glow-mature-countries";
import { GLOW_SUPERWALL_HISTORY_START_MS, glowPaywallMigrationExperiment } from "./glow-paywall-migration";
import { loadUserJourney } from "./user-journey-queries";
import { journeyCohortAttributeKeys, withJourneyConversions } from "./journey-cohort-conversions";
import { buildGlowPaywallCohortComparisons, GLOW_PAYWALL_COHORT_KEYS, type GlowPaywallCohortComparisons } from "./glow-paywall-cohort-comparisons";
import { buildVersyYearlyPriceComparison, VERSY_YEARLY_PRICE_ATTRIBUTE_KEYS, VERSY_RECOVERY_PRICE_ATTRIBUTE_KEYS, isVersyYearlyPriceAssignment, VERSY_YEARLY_PRICES, type VersyYearlyPriceComparison } from "./versy-yearly-price-cohorts";
import { buildVersyPaywallComparison, VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE, VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE, type VersyPaywallComparison } from "./versy-paywall-comparison";
import type { PaywallCohortComparison } from "./glow-paywall-cohort-comparisons";
import { withJourneyInstallVersions, type UserJourneyReport } from "./user-journey";
import { orderAppExperiments } from "./app-experiment-order";
import { appAnalyticsPeriodRange as periodRange, appAnalyticsTrendBucket as trendBucket, appAnalyticsBucketSql as superwallBucketExpression } from "./app-analytics-time";
import { loadNativePaywalls } from "./native-paywall-queries";
import { glowExperimentStart } from "./glow-experiment-window";
import { pokyExperimentStart } from "./poky-experiment-window";
import type { NativePaywallReport } from "./native-paywall-analytics";
import { isMobileMoneyEvent } from "./mobile-app-money";
import { POKY_TRIAL_OFFER_ATTRIBUTE_KEYS, pokyTrialOfferExperiment } from "./poky-trial-offer";
import { POKY_PLAN_DESIGN_V2_ID, POKY_PLAN_DESIGN_V2_ATTRIBUTE_KEYS, POKY_PLAN_DESIGN_V2_VARIANTS } from "./poky-plan-design";
import { buildPokyPaywallFlowComparison } from "./poky-paywall-flow-cohorts";
import { buildAppCountryComparisons, type AppCountryComparisons } from "./app-country-comparisons";
import { paidSubscriptionActivity } from "./paid-subscription-activity";
import { installCohortCountries } from "./install-cohort-countries";
import { subscriptionActiveAt } from "./subscription-retention";
import type { ActiveTrials } from "./active-trials";
import { matchedCohortInstall } from "./experiment-install-cohort";
import { emptyRealizedAppu, mergeRealizedAppu, realizedAppuByUser, realizedAppuMember, type WithRealizedAppu } from "./realized-appu";
import { buildAppOverviewCohorts, type AppOverviewCohorts } from "./app-overview-cohorts";
import { APPLE_ADS_KEYWORD_ATTRIBUTE_KEYS, buildAppleAdsKeywordReport, type AppleAdsKeywordReport } from "./apple-ads-keyword-analytics";
import { addAppleKeywordSpend, keywordMatureEnd, keywordUtcStart } from "./apple-ads-keyword-spend";
import { compactAppDataView } from "./app-analytics-data-view";
import { analyticsCountryOptions, monthlyCountryProceeds } from "./analytics-country-options";

type Period = "day" | "yesterday" | "3days" | "week" | "month" | "all";

export type MobileAppTrendPoint = {
  bucket: Date;
  downloads: number;
  revenue: number;
  trials: number;
  paid: number;
};

export type MobileAppCountryRow = WithOfferBreakdown & WithRealizedAppu & {
  country: string;
  installs: number;
  proceeds: number;
  trials: number;
  converted: number;
  paid: number;
};

export type MobileAppPlanCountryRow = {
  country: string;
  installs: number;
  yearlySubs: number;
  weeklySubs: number;
  yearlyProceeds: number;
  weeklyProceeds: number;
};

export type RetentionSlice = {
  eligible: number;
  retained: number;
};

export type MobileAppRetentionCountryRow = {
  country: string;
  installs: number;
  overall: { d1: RetentionSlice; d7: RetentionSlice; d30: RetentionSlice };
  yearly: { d1: RetentionSlice; d7: RetentionSlice; d30: RetentionSlice };
  weekly: { d1: RetentionSlice; d7: RetentionSlice; d30: RetentionSlice };
};

export type MobileAppExperimentSlice = WithOfferBreakdown & WithRealizedAppu & {
  day8?: Day8Proceeds;
  offersD7?: WithOfferBreakdown;
  offersD14?: WithOfferBreakdown;
  users: number;
  sessions: number;
  sessionUserDays?: number;
  installs: number;
  completed: number;
  trials: number;
  converted: number;
  paid: number;
  proceeds: number;
  proceedsVariance?: number;
  installsD7: number;
  proceedsD7: number;
  eligibleD7: number;
  retainedD7: number;
  installsD14: number;
  proceedsD14: number;
  eligibleD14: number;
  retainedD14: number;
  installsD30: number;
  proceedsD30: number;
  eligibleD30: number;
  retainedD30: number;
};

export type MobileAppExperimentVariant = MobileAppExperimentSlice & {
  key: string;
  label: string;
  countries: Record<string, MobileAppExperimentSlice>;
};

export type MobileAppExperimentScoreMetric =
  | "appu"
  | "download_paid"
  | "appu_d7"
  | "appu_d14"
  | "appu_d30"
  | "sessions_per_day";

export type MobileAppExperiment = {
  showDay8?: boolean;
  unavailableReason?: string;
  paidUsersOnly?: boolean;
  id: string;
  title: string;
  subtitle: string;
  variants: MobileAppExperimentVariant[];
  scoreMetrics?: MobileAppExperimentScoreMetric[];
  showCompletion?: boolean;
  completionLabel?: string;
  showTrials?: boolean;
  trialRateLabel?: string;
  showRetention?: boolean;
  showUsers?: boolean;
  showSessions?: boolean;
  sessionsLabel?: string;
  sessionsAvailable?: boolean;
  showInstalls?: boolean;
  showPaid?: boolean;
  showDownloadPaid?: boolean;
  paidRateLabel?: string;
  sessionDays?: number;
  elapsedDays?: number;
  /** False for descriptive version/cohort comparisons that are not randomized trials. */
  randomized?: boolean;
  planningNote?: string;
  languageComparisons?: { language: string; label: string; variants: MobileAppExperimentVariant[] }[];
  languageVariants?: Record<string, MobileAppExperimentVariant[]>;
};

export type TrialCancelBucket = {
  key: string;
  label: string;
  cancels: number;
  highlight?: boolean;
};

export type TrialCancelTiming = {
  activeTrials: ActiveTrials;
  trials: number;
  cancelled: number;
  cancelledBeforeQualified: number;
  buckets: TrialCancelBucket[];
};

export type MobileAppAnalytics = SnapshotMetadata & WithOfferBreakdown & {
  id: "glow" | "poky" | "versy";
  name: string;
  iconUrl: string;
  downloads: number;
  revenueCents: number;
  paid: number;
  trend: MobileAppTrendPoint[];
  overviewCohorts: AppOverviewCohorts | null;
  markets?: AnalyticsMarkets;
  countries: MobileAppCountryRow[];
  /** Countries/APPU and CR charts; Glow uses fully observed 72-hour cohorts. */
  dataCountries?: MobileAppCountryRow[];
  cohortDataAvailable: boolean;
  plans: MobileAppPlanCountryRow[];
  retention: MobileAppRetentionCountryRow[];
  experiments: MobileAppExperiment[];
  trialCancelTiming?: TrialCancelTiming | null;
  nativePaywalls?: NativePaywallReport | null;
  journalPractice?: JournalPracticeReport | null;
  onboardingExperience?: GlowOnboardingReport | null;
  userJourney?: UserJourneyReport | null;
  paywallCohortComparisons?: GlowPaywallCohortComparisons | null;
  yearlyPriceComparison?: VersyYearlyPriceComparison | null;
  versyPaywallComparison?: VersyPaywallComparison | null;
  paywallFlowComparison?: PaywallCohortComparison | null;
  countryComparisons?: AppCountryComparisons;
  appleAdsKeywords?: AppleAdsKeywordReport | null;
};

const SUPERWALL_ORGANIZATION_ID = 16256;
const POKY_APPLICATION_ID = 49771;
const VERSY_SUPERWALL_ORGANIZATION_ID = 25476;
const VERSY_SUPERWALL_APPLICATION_ID = 51393;
const VERSY_ANDROID_APPLICATION_ID = 58115;
const GLOW_SUPERWALL_ORGANIZATION_ID = 25476;
const GLOW_SUPERWALL_APPLICATION_ID = 54736;
const MAX_QUERY_CONCURRENCY = 6;
const EVENT_DUMP_LIMIT = 50_000;
const DAY_MS = 86_400_000;

const POKY_ICON_URL =
  "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/5e/46/3f/5e463fde-45e6-7fdc-ce5a-bb5b73af405d/AppIcon-0-0-1x_U007ephone-0-1-sRGB-85-220.png/512x512bb.jpg";
const VERSY_ICON_URL = "/community-icons/versy.png";
const GLOW_ICON_URL =
  "/community-icons/glow-wordmark.png";

const GLOW_ATTRIBUTE_KEYS = ["onboarding_variant", "yearly_product", "widget_screen_seen", GLOW_ONBOARDING_KEY, GLOW_ONBOARDING_COPY_KEY, GLOW_ONBOARDING_LEGACY_KEY] as const;
const VERSY_ATTRIBUTE_KEYS = [VERSY_SCROLL_ACCESS_ATTRIBUTE, VERSY_NOTE_ATTRIBUTE, VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE, VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE, "country", "scroll_bible_trial_screen_seen", "bible_widget_paywall_screen_seen", "verso_paywall_screen_seen", "onboarding_experiment_id", "onboarding_variant", "widget_screen_seen",
  "scroll_benefits_experiment_id", "scroll_benefits_variant", "scroll_benefits_allocation",
  "scroll_benefits_assigned_at", "scroll_benefits_screen_seen", "scroll_benefits_completed",
  "bible_widget_widget_screen_seen",
  "onboarding_paywall_experiment_id", "onboarding_paywall_layout_variant", "onboarding_paywall_access_variant",
  ...VERSY_YEARLY_PRICE_ATTRIBUTE_KEYS, ...VERSY_RECOVERY_PRICE_ATTRIBUTE_KEYS,
  "paywall_configuration_experiment_id", "paywall_configuration_variant", "versy_tracking_environment"] as const;
const POKY_ATTRIBUTE_KEYS = ["onboarding_plan_variant", "onboarding_plan_allocation", "onboarding_plan_design_variant", "onboarding_plan_design_allocation", ...POKY_PLAN_DESIGN_V2_ATTRIBUTE_KEYS, "poky_tracking_environment", ...POKY_TRIAL_OFFER_ATTRIBUTE_KEYS] as const;

type SuperwallQueryApp = {
  id: MobileAppAnalytics["id"] | typeof SOUSOU_ANALYTICS_APP.id;
  organizationId: number;
  applicationId: number;
  apiKey: string;
};

type SuperwallAppConfig = SuperwallQueryApp & {
  id: MobileAppAnalytics["id"];
  name: string;
  iconUrl: string;
  platform?: VersyAnalyticsPlatform;
};

type InstallRow = {
  appUserId: string;
  country: string;
  appVersion: string;
  language: string;
  installedAt: number;
};

type AttributedRow = {
  appUserId: string;
  name: string;
  originalTransactionId: string;
  transactionId: string;
  country: string;
  appVersion: string;
  productId: string;
  periodType: string;
  isTrialConversion: boolean;
  isRefund: boolean;
  netProceeds: number | null;
  eventTs: number;
  attributionTs: number;
  installedAt: number;
  expiresAt: number;
  purchasedAt?: number;
};

type SessionRow = {
  id: string;
  appUserId: string;
  eventTs: number;
};

type AppFacts = {
  pickerCountries?: { country: string; proceeds: number }[];
  comparisonCohort?: { installs: InstallRow[]; events: AttributedRow[] };
  migrationHistory?: { installs: InstallRow[]; events: AttributedRow[]; startMs: number };
  sessionDataAvailable: boolean;
  startMs: number;
  endMs: number;
  sessionDays: number;
  sessionFromMs: number;
  sessionToMs: number;
  installs: InstallRow[];
  attributes: Map<string, Record<string, string>>;
  events: AttributedRow[];
  sessions: SessionRow[];
};

type AttributeExperimentDefinition = {
  paidUsersOnly?: boolean;
  assignmentCheck?: (attributes: Record<string, string>) => boolean;
  id: string;
  title: string;
  subtitle: string;
  attributeKeys: string[];
  variants: { key: string; label: string; attributes: Record<string, string | string[]> }[];
  scoreMetrics: MobileAppExperimentScoreMetric[];
  showRetention?: boolean;
  showTrials?: boolean;
  showCompletion?: boolean;
  completionLabel?: string;
  completionCheck?: (attributes?: Record<string, string>) => boolean;
  countAssignedUsers?: boolean;
  includeSessions?: boolean;
  sessionAudience?: "all_installs";
  sessionsLabel?: string;
  showUsers?: boolean;
  showSessions?: boolean;
  showInstalls?: boolean;
  showPaid?: boolean;
  showDownloadPaid?: boolean;
};

let activeQueries = 0;
const queryWaiters: Array<() => void> = [];

export async function getMobileAppById(
  period: Period,
  id: MobileAppAnalytics["id"],
  options?: { sessions?: boolean; includeReports?: boolean; platform?: VersyAnalyticsPlatform },
) {
  const sessions = options?.sessions !== false;
  const includeReports = options?.includeReports !== false;
  if (id === "poky") return getPokyAnalytics(period, true, false, includeReports);
  if (id === "glow") return getGlowAnalytics(period, true, sessions, includeReports);
  return getVersyAnalytics(period, true, sessions, includeReports, options?.platform);
}

export async function getMobileAppSummary(period: Period, id: MobileAppAnalytics["id"]) {
  try {
    return await getMobileAppById(period, id, { sessions: false, includeReports: false });
  } catch (error) {
    logAnalytics("tap_and_swipe.mobile_app_analytics_failed", {
      app: id,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function getMobileAppAnalytics(period: Period) {
  const results = await Promise.all((["poky", "glow", "versy"] as const).map((id) => getMobileAppSummary(period, id)));
  return results.filter((app) => app !== null);
}

export async function getSousouAnalytics(period: Period): Promise<SousouAnalyticsReport> {
  const apiKey = process.env.SUPERWALL_SOUSOU_API_KEY?.trim();
  const empty = { onboarding: { started: 0, completed: 0 }, journey: null, versions: [] };
  if (!apiKey) return { status: "setup_required", ...empty };

  const app = { id: SOUSOU_ANALYTICS_APP.id, organizationId: 25765, applicationId: 59579, apiKey };
  try {
    return await analyticsSnapshot(`mobile:sousou:${period}:v2`, async () => {
      const { since, before } = periodRange(period);
      const asOf = Date.now();
      const start = clickhouseDate(since);
      const [installs, attributes, events] = await Promise.all([
        fetchInstallCohort(app, start, clickhouseDate(before)),
        fetchUserAttributes(app, SOUSOU_ANALYTICS_ATTRIBUTES),
        // The original purchase can predate the selected window and still identify a renewal's owner.
        fetchAttributedEvents(app, clickhouseDate(periodRange("all").since)),
      ]);
      return buildSousouAnalytics(installs, events, attributeMap(attributes), since.getTime(), before.getTime(), asOf);
    }, { maxAgeMs: 5 * 60_000 });
  } catch (error) {
    logAnalytics("tap_and_swipe.sousou_analytics_failed", { error: error instanceof Error ? error.message : String(error) });
    return { status: "unavailable", ...empty };
  }
}

async function getGlowAnalytics(period: Period, includeCountries = false, sessions = true, includeReports = true): Promise<MobileAppAnalytics> {
  const apiKey = process.env.SUPERWALL_GLOW_API_KEY?.trim();
  if (!apiKey) throw new Error("SUPERWALL_GLOW_API_KEY is not configured");

  return getSuperwallAppAnalytics(
    period,
    {
      id: "glow",
      name: "Glow",
      iconUrl: GLOW_ICON_URL,
      organizationId: GLOW_SUPERWALL_ORGANIZATION_ID,
      applicationId: GLOW_SUPERWALL_APPLICATION_ID,
      apiKey,
    },
    includeCountries,
    sessions,
    includeReports,
  );
}

async function getPokyAnalytics(period: Period, includeCountries = false, sessions = false, includeReports = true): Promise<MobileAppAnalytics> {
  const apiKey = process.env.SUPERWALL_POKY_API_KEY?.trim();
  if (!apiKey) throw new Error("SUPERWALL_POKY_API_KEY is not configured");

  return getSuperwallAppAnalytics(
    period,
    {
      id: "poky",
      name: "Poky",
      iconUrl: POKY_ICON_URL,
      organizationId: SUPERWALL_ORGANIZATION_ID,
      applicationId: POKY_APPLICATION_ID,
      apiKey,
    },
    includeCountries,
    sessions,
    includeReports,
  );
}

async function getVersyAnalytics(period: Period, includeCountries = false, sessions = true, includeReports = true,
  platform: VersyAnalyticsPlatform = "ios"): Promise<MobileAppAnalytics> {
  const apiKey = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!apiKey) throw new Error("SUPERWALL_VERSY_API_KEY is not configured");

  return getSuperwallAppAnalytics(period, versyConfig(apiKey, platform), includeCountries, sessions, includeReports);
}

function versyConfig(apiKey: string, platform: VersyAnalyticsPlatform): SuperwallAppConfig {
  return {
    id: "versy", name: "Versy", iconUrl: VERSY_ICON_URL,
    organizationId: VERSY_SUPERWALL_ORGANIZATION_ID,
    applicationId: platform === "android" ? VERSY_ANDROID_APPLICATION_ID : VERSY_SUPERWALL_APPLICATION_ID,
    apiKey, platform,
  };
}

// Product pulse needs only the price and team-note cohorts. Keep the same install,
// production, transaction-chain and maturity logic as the full mobile report.
export async function getVersyLabProceeds(platform: VersyAnalyticsPlatform, key: string, asOf: number) {
  const { since, before } = periodRange("month");
  const facts = await loadAppFacts(versyConfig(key, platform), clickhouseDate(since), clickhouseDate(before),
    since.getTime(), before.getTime(), false, false, "lab");
  const { installs, events } = facts.comparisonCohort ?? facts;
  const { attributes } = facts;
  return {
    yearlyPriceComparison: buildVersyYearlyPriceComparison(installs, events, attributes, asOf, platform, true),
    versyPaywallComparison: {
      noteExperiment: buildVersyNoteReport(installs, events, attributes, 0, asOf + 1, asOf, "assignment", false, platform),
    },
  };
}

async function getSuperwallAppAnalytics(
  period: Period,
  app: SuperwallAppConfig,
  includeCountries = false,
  sessions = true,
  includeReports = true,
): Promise<MobileAppAnalytics> {
  const versyDetail = includeCountries && app.id === "versy";
  const cacheKey = `${app.id}:${period}:${includeCountries ? "detail" : "list"}${sessions ? "" : ":nosessions"}${includeReports ? "" : ":data"}:install-v${experimentMinimumInstallVersion(app.id) ?? "all"}${app.id === "poky" ? ":offer-merged-flows-us-hp-20261025" : app.id === "versy" ? ":yearly-recovery-prices-20261118:trial-maturity-v2:yearly-price-retirement-v1" : ":yearly-trial3-20261023"}:${app.id === "poky" ? "keyword-cohorts-v2" : "keyword-cohorts-v3-matched-roas"}${versyDetail ? ":note-languages-v2:meta-onboarding" : ""}${includeCountries ? ":monthly-country-picker-v1" : ""}`;
  const iosLearnDetail = versyDetail && app.platform === "ios";
  const previousIosDetailRevision = ":spain-brazil-country-picker-v1:widget-learn-v2";
  const detailRevision = iosLearnDetail ? `${previousIosDetailRevision}:experiments-d8-v2:spain-recovery-v1`
    : versyDetail ? ":spain-brazil-country-picker-v1:experiments-d8-v2"
    : includeCountries && app.id === "glow" ? ":france-prices-no-note-v1:journal-practice-v2"
    : includeCountries && app.id === "poky" ? ":default-paywall-flow-v1:plan-b-v2-rollout:offer-v5" : "";
  const snapshotKey = `mobile:${app.platform === "android" ? "android:" : ""}${cacheKey}${detailRevision}`;
  const labCohorts = versyDetail && period === "month" && !includeReports;
  const revision = labCohorts ? ":annual-by-experiment:d8-variance-v4" : "";
  return analyticsSnapshot(versyDetail ? `${snapshotKey}:variant-runs${revision}` : snapshotKey, () =>
    loadSuperwallAppAnalytics(period, app, includeCountries, sessions, includeReports), {
    project: includeReports ? undefined : (report) => compactAppDataView(report, iosLearnDetail),
    maxAgeMs: app.platform === "android" ? 90_000 : labCohorts ? 300_000 : undefined,
    // The projection can remove older Glow keyword estimates. Versy's old snapshots contain outdated trial maturity.
    fallbackKeys: app.id === "glow" && !includeCountries && !includeReports
        ? [`mobile:${cacheKey.replace("keyword-cohorts-v3-matched-roas", "keyword-cohorts-v2")}`] : [],
  });
}

async function loadSuperwallAppAnalytics(
  period: Period,
  app: SuperwallAppConfig,
  includeCountries: boolean,
  sessions: boolean,
  includeReports: boolean,
): Promise<MobileAppAnalytics> {
  const { since, before } = periodRange(period);
  const bucketExpression = superwallBucketExpression(period);
  const start = clickhouseDate(since);
  const end = clickhouseDate(before);
  const startMs = since.getTime();
  const endMs = before.getTime();
  const keywordStartMs = keywordUtcStart(startMs);
  const keywordEndMs = Math.min(Date.now(), keywordUtcStart(endMs + DAY_MS - 1));
  const android = app.platform === "android";
  const minimumInstallVersion = android ? VERSY_ANDROID_INSTALL_VERSION : experimentMinimumInstallVersion(app.id);
  const comparisonStartMs = minimumInstallVersion ? 0 : startMs;
  const comparisonEndMs = minimumInstallVersion ? Date.now() : endMs;

  const downloadsQuery = `
    SELECT bucket, sum(hourly_downloads) AS downloads
    FROM (
      SELECT ${bucketExpression} AS bucket, ts, uniqMerge(count) AS hourly_downloads
      FROM sw.events_hr_agg
      WHERE applicationId = ${app.applicationId}
        AND isSandbox = 0
        AND name = 'first_seen'
        AND ts >= toDateTime64('${start}', 6, 'UTC')
        AND ts < toDateTime64('${end}', 6, 'UTC')
        AND ts < now()
      GROUP BY bucket, ts
    )
    GROUP BY bucket
    ORDER BY bucket
    FORMAT JSON
  `;
  const revenueFactsQuery = `
      SELECT ${bucketExpression} AS bucket, name, originalTransactionId, transactionId, isRefund,
        argMax(productId, attributionTs) AS productId,
        if(
          isRefund = 1,
          -abs(toFloat64(argMax(proceeds, attributionTs))),
          toFloat64(argMax(proceeds, attributionTs))
        ) AS net_proceeds
      FROM open_revenue.attributed_events_by_ts_rep FINAL
      WHERE applicationId = ${app.applicationId}
        AND isSandbox = 0
        AND source = 'integration'
        AND (name IN ('initial_purchase', 'renewal', 'non_renewing_purchase') OR isRefund = 1)
        AND isFamilyShare = 0
        AND proceeds IS NOT NULL
        AND ts >= toDateTime64('${start}', 6, 'UTC')
        AND ts < toDateTime64('${end}', 6, 'UTC')
        AND ts < now()
      GROUP BY bucket, name, originalTransactionId, transactionId, isRefund
  `;
  const revenueQuery = `SELECT bucket, ${app.id === "versy" ? "sum(net_proceeds)" : "round(sum(net_proceeds), 2)"} AS revenue
    FROM (${revenueFactsQuery}) GROUP BY bucket ORDER BY bucket FORMAT JSON`;
  const offerQuery = `SELECT ifNull(nullIf(productId, ''), 'unknown') AS product,
    sum(net_proceeds) AS proceeds,
    uniqExactIf(originalTransactionId, net_proceeds > 0 AND isRefund = 0) AS subscriptions
    FROM (${revenueFactsQuery}) GROUP BY product FORMAT JSON`;


  const [downloadResult, revenueResult, factsResult, paywallResult, journeyResult, onboardingExperienceResult, offerResult, keywordFactsResult, journalPracticeResult] = await Promise.allSettled([
    querySuperwall<{ bucket: string; downloads: string | number }>(
      downloadsQuery,
      app.organizationId,
      app.apiKey,
    ),
    querySuperwall<{ bucket: string; revenue: string | number | null }>(
      revenueQuery,
      app.organizationId,
      app.apiKey,
    ),
    includeCountries ? loadAppFacts(app, start, end, startMs, endMs, sessions, includeReports) : Promise.resolve(null),
    includeCountries && includeReports && !android
      ? loadNativePaywalls(
          <T,>(sql: string) => querySuperwall<T>(sql, app.organizationId, app.apiKey),
          app.applicationId,
          minimumInstallVersion ? comparisonStartMs : app.id === "glow"
            ? glowExperimentStart(startMs)
            : app.id === "poky" ? pokyExperimentStart(startMs) : startMs,
          comparisonEndMs,
          minimumInstallVersion,
        )
      : Promise.resolve(null),
    includeCountries && !android
      ? loadUserJourney(
          <T,>(sql: string) => querySuperwall<T>(sql, app.organizationId, app.apiKey),
          app.id,
          app.applicationId,
          minimumInstallVersion ? clickhouseDate(new Date(0)) : start,
          minimumInstallVersion ? clickhouseDate(new Date(comparisonEndMs)) : end,
          minimumInstallVersion,
          true,
        )
      : Promise.resolve(null),
    includeCountries && includeReports && app.id === "glow"
      ? loadGlowOnboardingExperience(<T,>(sql: string) => querySuperwall<T>(sql, app.organizationId, app.apiKey), app.applicationId,
          comparisonStartMs, comparisonEndMs, minimumInstallVersion)
      : Promise.resolve(null),
    app.id === "versy" ? querySuperwall<{ product: string; proceeds: number | string; subscriptions: number | string }>(
      offerQuery, app.organizationId, app.apiKey,
    ) : Promise.resolve(null),
    includeCountries && app.id !== "poky" && !android ? loadAppFacts(app, clickhouseDate(new Date(keywordStartMs)),
      clickhouseDate(new Date(keywordEndMs)), keywordStartMs, keywordEndMs, false, false) : Promise.resolve(null),
    // Activity uses assignment dates, including upgrades, independently of install cohorts.
    includeCountries && app.id === "glow" && !android
      ? loadJournalPractice(<T,>(sql: string) => querySuperwall<T>(sql, app.organizationId, app.apiKey),
          app.applicationId, startMs, endMs)
      : Promise.resolve(null),
  ]);

  if (downloadResult.status === "rejected") throw downloadResult.reason;
  if (revenueResult.status === "rejected") throw revenueResult.reason;
  if (factsResult.status === "rejected") {
    logAnalytics("tap_and_swipe.mobile_app_facts_failed", {
      app: app.id,
      error: factsResult.reason instanceof Error ? factsResult.reason.message : String(factsResult.reason),
    });
  }

  const facts = factsResult.status === "fulfilled" ? factsResult.value : null;
  let appleAdsKeywords: AppleAdsKeywordReport | null = null;
  if (keywordFactsResult.status === "fulfilled" && keywordFactsResult.value) {
    const source = keywordFactsResult.value, asOf = Date.now();
    const matureEnd = Math.max(keywordStartMs, Math.min(keywordEndMs, keywordMatureEnd(asOf)));
    appleAdsKeywords = buildAppleAdsKeywordReport(source.installs, source.events, source.attributes, keywordStartMs, keywordEndMs, asOf);
    const mature = buildAppleAdsKeywordReport(source.installs, source.events, source.attributes, keywordStartMs, matureEnd, asOf);
    const managed = app.id === "glow" ? ["2144907578", "2144909195", "2144928240"] : ["2144909436", "2144908600"];
    const campaigns = [...new Set([...managed, ...appleAdsKeywords.rows.map((row) => row.campaignId)])].filter((id) => /^\d+$/.test(id));
    appleAdsKeywords = await addAppleKeywordSpend(appleAdsKeywords, mature, keywordStartMs, keywordEndMs, matureEnd, campaigns);
  }
  const comparisonFacts: AppFacts | null = facts?.comparisonCohort ? {
    ...facts, ...facts.comparisonCohort, migrationHistory: undefined,
    startMs: facts.comparisonCohort.installs.reduce((earliest, install) => Math.min(earliest, install.installedAt), comparisonEndMs),
    endMs: comparisonEndMs,
  } : facts;
  const trend = mergeTrend(
    downloadResult.value.map((row) => ({
      bucket: parseClickhouseDate(row.bucket),
      downloads: Number(row.downloads),
    })),
    revenueResult.value.map((row) => ({
      bucket: parseClickhouseDate(row.bucket),
      revenue: Number(row.revenue ?? 0),
    })),
    facts ? trialTrendFromFacts(facts, period) : [],
    facts ? paidTrendFromFacts(facts, period) : [],
  );
  const countries = facts ? countriesFromFacts(facts) : [];
  const pickerCountries = facts?.pickerCountries ?? [];
  const dataCountries = facts ? app.id === "glow" ? glowMatureCountries(facts) : installCohortCountries(facts) : [];
  const includePlanCards = Boolean(facts) && app.id !== "glow";
  const plans = includePlanCards && facts ? plansFromFacts(facts) : [];
  const retention = includePlanCards && facts ? retentionFromFacts(facts) : [];
  const yearlyPriceComparison = app.id === "versy" && comparisonFacts
    ? buildVersyYearlyPriceComparison(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes, comparisonEndMs, app.platform,
        period === "month" && includeCountries && !includeReports) : null;
  const experiments = comparisonFacts && includeReports
    ? app.id === "glow"
      ? glowExperiments(comparisonFacts)
      : app.id === "poky"
        ? pokyExperiments(comparisonFacts)
        : android && yearlyPriceComparison ? [
          versyNoteExperiment(comparisonFacts, comparisonEndMs, "android"),
          ...versyAndroidPriceExperiments(yearlyPriceComparison),
        ] : versyExperiments(comparisonFacts)
    : [];
  const trialCancelTiming = app.id !== "poky" && comparisonFacts && minimumInstallVersion
    ? installCohortTrialSurvival(comparisonFacts.installs, comparisonFacts.events, minimumInstallVersion, comparisonEndMs) : null;

  const androidJourney = android && comparisonFacts && includeCountries ? await (async () => {
    try {
      const { fetchVersyAndroidJourneyScreens } = await import("./versy-product-queries");
      const screens = comparisonFacts.installs.length ? await fetchVersyAndroidJourneyScreens(new Date(comparisonFacts.startMs), new Date(comparisonEndMs)) : new Map();
      return buildVersyAndroidJourney(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes, screens, comparisonEndMs);
    } catch (error) {
      logAnalytics("tap_and_swipe.versy_android_journey_failed", { error: error instanceof Error ? error.message : String(error) });
      return { status: "unavailable" as const, title: "User journey", variants: [], countries: {}, note: "Android onboarding events could not be loaded from PostHog." };
    }
  })() : null;
  const journeyResponse = androidJourney ?? (journeyResult.status === "fulfilled" ? journeyResult.value : null);
  const journeyCountries = journeyResponse?.countries;
  const journeyBase: UserJourneyReport | null = journeyResponse ? { status: journeyResponse.status, title: journeyResponse.title,
    variants: journeyResponse.variants, versions: "versions" in journeyResponse ? journeyResponse.versions : undefined, note: journeyResponse.note } : null;
  let journey = withJourneyInstallVersions(journeyBase, comparisonFacts?.installs ?? []);
  if (journey && comparisonFacts && !android) journey = withJourneyConversions(journey, app.id, comparisonFacts.installs, comparisonFacts.events,
    comparisonFacts.attributes, comparisonStartMs, comparisonEndMs, comparisonEndMs);
  const conversions = comparisonFacts ? versionCohortConversions(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes, comparisonStartMs, comparisonEndMs, comparisonEndMs) : null;
  if (journey?.versions && conversions) journey.versions = journey.versions.map((cohort) => ({
    ...cohort, conversions: conversions.get(cohort.version),
  }));

  const markets = facts ? buildAnalyticsMarkets({ period, startMs, endMs, installs: facts.installs, events: facts.events, attributes: facts.attributes, downloads: [] },
    includeReports ? undefined : analyticsCountryOptions(app.id, pickerCountries).map((country) => country.code)) : undefined;
  if (facts && markets) {
    const owners = new Map<string, { user: string; at: number }>();
    for (const event of facts.events) {
      if (event.name !== "initial_purchase" || event.isRefund || !event.appUserId) continue;
      const owner = owners.get(event.originalTransactionId);
      if (!owner || event.eventTs < owner.at) owners.set(event.originalTransactionId, { user: event.appUserId, at: event.eventTs });
    }
    for (const slice of Object.values(markets.slices)) {
      const installs = facts.installs.filter((row) => (slice.language === "all" || marketLanguage(row.language) === slice.language)
        && (slice.country === "all" || marketCountry(row.country) === slice.country));
      const users = new Set(installs.map((row) => row.appUserId));
      const subset = { ...facts, installs, events: facts.events.filter((row) => users.has(owners.get(row.originalTransactionId)?.user ?? row.appUserId)),
        sessions: facts.sessions.filter((row) => users.has(row.appUserId)) };
      slice.dataCountries = app.id === "glow" ? glowMatureCountries(subset) : installCohortCountries(subset);
      slice.plans = app.id === "glow" ? [] : plansFromFacts(subset);
      slice.retention = app.id === "glow" ? [] : retentionFromFacts(subset);
      slice.trialCancelTiming = null;
    }
  }

  const offers: WithOfferBreakdown = {};
  if (offerResult.status === "fulfilled" && offerResult.value) offers.offerBreakdown = Object.fromEntries(
    offerResult.value.map((row) => [row.product, { proceeds: Number(row.proceeds), subscriptions: Number(row.subscriptions), missingMoney: false }]),
  );
  return {
    ...offers,
    id: app.id,
    name: app.name,
    iconUrl: app.iconUrl,
    downloads: trend.reduce((sum, point) => sum + point.downloads, 0),
    revenueCents: Math.round(trend.reduce((sum, point) => sum + point.revenue, 0) * 100),
    paid: countries.reduce((sum, row) => sum + row.paid, 0),
    trend,
    overviewCohorts: includeCountries ? buildAppOverviewCohorts({
      period, startMs, endMs,
      installs: facts?.installs ?? [],
      events: facts?.events ?? [],
      downloads: trend,
      attributes: facts?.attributes,
      available: Boolean(facts),
    }) : null,
    markets,
    countries,
    dataCountries,
    cohortDataAvailable: Boolean(facts),
    plans,
    retention,
    experiments: orderAppExperiments(app.id, experiments),
    trialCancelTiming,
    journalPractice: journalPracticeResult.status === "fulfilled" ? journalPracticeResult.value : null,
    onboardingExperience: onboardingExperienceResult.status === "fulfilled" ? onboardingExperienceResult.value : {
      status: "unavailable", asOf: Date.now(), rows: [], warnings: ["Onboarding reporting is temporarily unavailable."],
    },
    nativePaywalls: paywallResult.status === "fulfilled" ? paywallResult.value : {
      status: "unavailable", asOf: Date.now(), groups: [], warnings: ["Paywall reporting is temporarily unavailable."],
    },
    userJourney: journey,
    paywallCohortComparisons: app.id === "glow" && comparisonFacts
      ? buildGlowPaywallCohortComparisons(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes,
          comparisonStartMs, comparisonEndMs, comparisonEndMs) : null,
    yearlyPriceComparison,
    versyPaywallComparison: app.id === "versy" && comparisonFacts
      ? buildVersyPaywallComparison(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes, comparisonEndMs, app.platform) : null,
    paywallFlowComparison: app.id === "poky" && comparisonFacts
      ? buildPokyPaywallFlowComparison(comparisonFacts.installs, comparisonFacts.events, comparisonFacts.attributes,
          comparisonStartMs, comparisonEndMs, comparisonEndMs) : null,
    countryComparisons: comparisonFacts ? buildAppCountryComparisons({ appId: app.id, countries: pickerCountries, installs: comparisonFacts.installs,
      events: comparisonFacts.events, attributes: comparisonFacts.attributes, asOf: comparisonEndMs,
      journey: journeyBase, journeyCountries, platform: app.platform }) : undefined,
    appleAdsKeywords,
  };
}

function versyAndroidPriceExperiments(report: VersyYearlyPriceComparison): MobileAppExperiment[] {
  return ([
    { id: VERSY_ANDROID_YEARLY_EXPERIMENT, title: "Yearly prices", subtitle: "Equal thirds · seven-day trials", comparison: report.current, showTrials: true },
    { id: VERSY_ANDROID_RECOVERY_EXPERIMENT, title: "Recovery prices", subtitle: "50/50 · independent · no trial", comparison: report.recovery, showTrials: false },
  ]).map(({ id, title, subtitle, comparison, showTrials }) => {
    const incomplete = comparison.rows.some(({ conversions }) => conversions?.global.missingMoney || conversions?.global.missingProceeds || conversions?.global.missingInstallMoney);
    return { id, title, subtitle, showTrials, showDay8: true, showDownloadPaid: true, randomized: true, scoreMetrics: ["appu", "download_paid"],
      unavailableReason: incomplete ? "Some transaction amounts or identities are missing." : undefined,
      variants: incomplete ? [] : comparison.rows.map((row) => {
        const metric = row.conversions?.global;
        return { ...emptyExperimentVariant(row.version, comparison.labels[row.version]),
          installs: row.installs, users: row.installs, trials: metric?.trials ?? 0, converted: metric?.paid ?? 0,
          paid: metric?.installPaid ?? 0, proceeds: metric?.proceeds ?? 0, proceedsVariance: metric?.proceedsVariance ?? undefined,
          offerBreakdown: metric?.offerBreakdown, realizedAppu: metric?.realizedAppu, day8: metric?.day8 };
      }) };
  });
}


/** Fresh rolling windows for the morning Slack report; all production languages. */
export async function getDailyMobileAppReport(id: "glow" | "versy" | "poky", endMs: number) {
  const configs = {
    glow: { name: "Glow", iconUrl: GLOW_ICON_URL, organizationId: GLOW_SUPERWALL_ORGANIZATION_ID, applicationId: GLOW_SUPERWALL_APPLICATION_ID },
    versy: { name: "Versy", iconUrl: VERSY_ICON_URL, organizationId: VERSY_SUPERWALL_ORGANIZATION_ID, applicationId: VERSY_SUPERWALL_APPLICATION_ID },
    poky: { name: "Poky", iconUrl: POKY_ICON_URL, organizationId: SUPERWALL_ORGANIZATION_ID, applicationId: POKY_APPLICATION_ID },
  };
  const apiKey = process.env[`SUPERWALL_${id.toUpperCase()}_API_KEY`]?.trim();
  if (!apiKey) throw new Error("Daily app analytics credentials missing");
  const startMs = endMs - 2 * DAY_MS;
  const facts = await loadAppFacts({ id, ...configs[id], apiKey },
    clickhouseDate(new Date(startMs)), clickhouseDate(new Date(endMs)), startMs, endMs, false, false);
  return { appId: id, generatedAt: new Date().toISOString(), ...buildDailyAppReport(facts, endMs) };
}

async function loadAppFacts(
  app: SuperwallAppConfig,
  start: string,
  end: string,
  startMs: number,
  endMs: number,
  includeSessions: boolean,
  includeReports: boolean,
  view: "full" | "lab" = "full",
): Promise<AppFacts> {
  const android = app.platform === "android";
  const environmentKey = android ? "build_environment" : app.id === "versy" ? "versy_tracking_environment" : app.id === "poky" ? "poky_tracking_environment" : null;
  const keys = android ? VERSY_ANDROID_ATTRIBUTE_KEYS : view === "lab"
    ? ["versy_tracking_environment", VERSY_NOTE_ATTRIBUTE, ...VERSY_YEARLY_PRICE_ATTRIBUTE_KEYS,
        ...VERSY_RECOVERY_PRICE_ATTRIBUTE_KEYS, ...ACQUISITION_ATTRIBUTE_KEYS]
    : [...new Set([...(includeReports ? attributeKeysFor(app.id) : ACQUISITION_ATTRIBUTE_KEYS), ...journeyCohortAttributeKeys(app.id),
    ...(app.id === "glow" || app.id === "versy" ? APPLE_ADS_KEYWORD_ATTRIBUTE_KEYS : []),
    ...(app.id === "glow" ? GLOW_PAYWALL_COHORT_KEYS : []), ...(app.id === "versy" ? VERSY_ATTRIBUTE_KEYS : []),
    ...(app.id === "poky" ? POKY_TRIAL_OFFER_ATTRIBUTE_KEYS : []),
    ...(environmentKey ? [environmentKey] : [])])];
  const hasMigrationHistory = includeReports && (app.id === "poky" || app.id === "glow");
  const historyStartMs = app.id === "poky" ? pokyExperimentStart(0) - 30 * DAY_MS
    : app.id === "glow" ? GLOW_SUPERWALL_HISTORY_START_MS : startMs;
  const fetchStart = hasMigrationHistory ? clickhouseDate(new Date(Math.min(startMs, historyStartMs))) : start;
  const minimumInstallVersion = android ? VERSY_ANDROID_INSTALL_VERSION : experimentMinimumInstallVersion(app.id);
  const sessionRange = sessionWindow(startMs, endMs);
  const fetchSessions = includeSessions && (app.id === "poky" || app.id === "versy");
  const pickerAsOf = Date.now();
  const pickerStartMs = pickerAsOf - 30 * DAY_MS;
  const installPromise = fetchInstallCohort(app, fetchStart, end, minimumInstallVersion);
  const [installResult, attributeResult, eventResult, sessionResult] = await Promise.allSettled([
    installPromise,
    view === "lab" ? fetchLabAttributes(app, keys) : keys.length ? fetchUserAttributes(app, keys) : Promise.resolve([]),
    // Keep a full monthly transaction window even for Today/Yesterday, while retaining
    // older events required to attribute experiment subscription chains correctly.
    installPromise.then((installs) => fetchAttributedEvents(app, clickhouseDate(new Date(
      Math.min(pickerStartMs, minimumInstallVersion
        ? installs.reduce((earliest, install) => Math.min(earliest, install.installedAt), Date.parse(`${fetchStart.replace(" ", "T")}Z`))
        : Date.parse(`${fetchStart.replace(" ", "T")}Z`)),
    )))),
    fetchSessions ? fetchSessionStarts(app, sessionRange.from, sessionRange.to) : Promise.resolve([]),
  ]);

  for (const [label, result] of [
    ["installs", installResult],
    ["attributes", attributeResult],
    ["events", eventResult],
    ["sessions", sessionResult],
  ] as const) {
    if (result.status === "rejected") {
      logAnalytics("tap_and_swipe.mobile_app_facts_partial", {
        app: app.id,
        part: label,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  }

  if (installResult.status === "rejected") throw installResult.reason;
  if (attributeResult.status === "rejected") throw attributeResult.reason;
  if (eventResult.status === "rejected") throw eventResult.reason;

  const attributes = attributeMap(attributeResult.value);
  const production = productionAnalyticsFilter(attributes, environmentKey, eventResult.value);
  const installs = installResult.value.filter((row) => production.user(row.appUserId));
  const events = eventResult.value.filter(production.event);

  return {
    pickerCountries: monthlyCountryProceeds(events, pickerAsOf),
    comparisonCohort: minimumInstallVersion ? { installs: experimentInstallCohort(installs, minimumInstallVersion), events } : undefined,
    migrationHistory: hasMigrationHistory
      ? { installs, events, startMs: historyStartMs } : undefined,
    startMs,
    endMs,
    sessionDays: sessionRange.days,
    sessionFromMs: sessionRange.from,
    sessionToMs: sessionRange.to,
    sessionDataAvailable: fetchSessions && sessionResult.status === "fulfilled",
    installs: installs.filter((row) => row.installedAt >= startMs && row.installedAt < endMs),
    attributes,
    events: events.filter((row) => row.eventTs >= startMs),
    sessions: sessionResult.status === "fulfilled" ? sessionResult.value.filter((row) => production.user(row.appUserId)) : [],
  };
}

function attributeKeysFor(id: SuperwallAppConfig["id"]) {
  const acquisition = ACQUISITION_ATTRIBUTE_KEYS;
  if (id === "glow") return [...GLOW_ATTRIBUTE_KEYS, ...acquisition];
  if (id === "poky") return [...POKY_ATTRIBUTE_KEYS, ...acquisition];
  return [...VERSY_ATTRIBUTE_KEYS, ...acquisition];
}

/** Monthly acquisition report deliberately includes every app version. */
export async function getVersyAcquisitionFacts(from: string, to: string, applicationId: 51393 | 58115 = VERSY_SUPERWALL_APPLICATION_ID) {
  const apiKey = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!apiKey) throw new Error("SUPERWALL_VERSY_API_KEY is not configured");
  const app: SuperwallAppConfig = { id: "versy", name: "Versy", iconUrl: VERSY_ICON_URL,
    organizationId: VERSY_SUPERWALL_ORGANIZATION_ID, applicationId, apiKey };
  const start = clickhouseDate(new Date(from)), end = clickhouseDate(new Date(to));
  const [installs, events, rows] = await Promise.all([
    fetchInstallCohort(app, start, end), fetchAttributedEvents(app, start),
    fetchUserAttributes(app, [...ACQUISITION_ATTRIBUTE_KEYS, "versy_tracking_environment"]),
  ]);
  const attributes = attributeMap(rows);
  const allowed = (id: string) => attributes.get(id)?.versy_tracking_environment !== "development";
  return { installs: installs.filter((row) => allowed(row.appUserId)),
    events: events.filter((row) => allowed(row.appUserId)), attributes };
}

async function fetchInstallCohort(app: SuperwallQueryApp, start: string, end: string, minimumInstallVersion?: string): Promise<InstallRow[]> {
  const rows = await querySuperwall<{
    appUserId: string;
    ver: string | null;
    country: string | null;
    installedAt: string | null;
    language: string | null;
  }>(
    `
SELECT
  appUserId,
  argMin(JSONExtractString(meta, 'appVersion'), ts) AS ver,
  argMin(JSONExtractString(meta, 'deviceLanguageCode'), ts) AS language,
  argMin(upper(ifNull(nullIf(JSONExtractString(headers, 'Cf-Ipcountry'), ''), 'unknown')), ts) AS country,
  argMin(appInstallDate, ts) AS installedAt
FROM sw.demand_score_events_rep
WHERE applicationId = ${app.applicationId}
  AND isSandbox = 0
  AND name = 'device_attributes'
  AND ts < now()
GROUP BY appUserId
HAVING (installedAt >= toDateTime64('${start}', 6, 'UTC')
  AND installedAt < toDateTime64('${end}', 6, 'UTC'))
  ${minimumInstallVersion ? `OR (${installVersionPredicateSql("ver", minimumInstallVersion)} AND installedAt < now())` : ""}
LIMIT 30000
FORMAT JSON
`.trim(),
    app.organizationId,
    app.apiKey,
  );

  if (rows.length >= 30000) throw new Error(`${app.id} install cohort exceeds the reporting limit.`);

  return rows.flatMap((row) => {
    if (!row.appUserId) return [];
    const installedAt = parseTs(row.installedAt);
    if (!Number.isFinite(installedAt)) return [];
    return [
      {
        appUserId: row.appUserId,
        country: normalizeCountry(row.country ?? "unknown"),
        appVersion: (row.ver ?? "").trim(),
        language: (row.language ?? "").trim(),
        installedAt,
      },
    ];
  });
}

// Group once per user instead of repeatedly splitting saturated key batches.
// Fail closed at the user limit, just as the raw attribute reader does for a single key.
async function fetchLabAttributes(app: SuperwallQueryApp, keys: string[]) {
  const rows = await querySuperwall<{ appUserId: string; attrs: [string, string][] }>(`
SELECT appUserId, groupArray(tuple(key, value)) AS attrs
FROM sw.user_attributes_rep FINAL
WHERE applicationId = ${app.applicationId}
  AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
  AND key IN (${keys.map(key => `'${key}'`).join(", ")})
GROUP BY appUserId
LIMIT 80000
FORMAT JSON`, app.organizationId, app.apiKey);
  if (!rows.length || rows.length >= 80000) throw new Error("Incomplete experiment attributes");
  return rows.flatMap(({ appUserId, attrs }) => attrs.map(([key, value]) => ({ appUserId, key, value })));
}

async function fetchUserAttributes(
  app: SuperwallQueryApp,
  keys: string[],
): Promise<{ appUserId: string; key: string; value: string }[]> {
  return loadCompleteAttributeRows(keys, (batch) => querySuperwall<{ appUserId: string; key: string; value: string }>(
    `
SELECT appUserId, key, value
FROM sw.user_attributes_rep FINAL
WHERE applicationId = ${app.applicationId}
  AND isSandbox = 0
  AND isDeleted = 0
  AND ts < now()
  AND key IN (${batch.map((key) => `'${key}'`).join(", ")})
LIMIT 80000
FORMAT JSON
`.trim(),
    app.organizationId,
    app.apiKey,
  ), 80000);
}

async function fetchAttributedEvents(app: SuperwallQueryApp, start: string): Promise<AttributedRow[]> {
  const rows = await querySuperwall<{
    appUserId: string | null;
    name: string;
    originalTransactionId: string;
    transactionId: string | null;
    country: string | null;
    ver: string | null;
    sku: string | null;
    period: string | null;
    isTrialConversion: string | number;
    isRefund: string | number;
    proceeds: string | number | null;
    eventTs: string;
    attributionTs: string;
    installedAt: string | null;
    expiresAt: string | null;
    purchasedAt: string | null;
  }>(
    `
SELECT
  appUserId,
  name,
  originalTransactionId,
  transactionId,
  ifNull(nullIf(countryCode, ''), 'unknown') AS country,
  ifNull(appVersion, '') AS ver,
  ifNull(productId, '') AS sku,
  lower(ifNull(periodType, '')) AS period,
  isTrialConversion,
  isRefund,
  proceeds,
  ts AS eventTs,
  attributionTs,
  installDate AS installedAt,
  expirationAt AS expiresAt,
  purchasedAt
FROM open_revenue.attributed_events_by_ts_rep FINAL
WHERE applicationId = ${app.applicationId}
  AND isSandbox = 0
  AND source = 'integration'
  AND isFamilyShare = 0
  AND (name IN ('initial_purchase', 'renewal', 'non_renewing_purchase', 'cancellation') OR isRefund = 1)
  AND ts >= toDateTime64('${start}', 6, 'UTC')
  AND ts < now()
LIMIT ${EVENT_DUMP_LIMIT}
FORMAT JSON
`.trim(),
    app.organizationId,
    app.apiKey,
  );

  if (rows.length >= EVENT_DUMP_LIMIT) {
    throw new Error(`${app.id} revenue events exceed the reporting limit.`);
  }

  const best = new Map<string, (typeof rows)[number]>();
  for (const row of rows) {
    const key = `${row.name}|${row.originalTransactionId}|${row.transactionId ?? ""}|${Number(row.isRefund) === 1}`;
    const prev = best.get(key);
    const attributionTs = parseTs(row.attributionTs);
    if (!prev || parseTs(prev.attributionTs) < attributionTs) best.set(key, row);
  }

  return [...best.values()].flatMap((row) => {
    const eventTs = parseTs(row.eventTs);
    if (!Number.isFinite(eventTs)) return [];
    const proceeds = row.proceeds == null || row.proceeds === "" ? null : Number(row.proceeds);
    const isRefund = Number(row.isRefund) === 1;
    return [
      {
        appUserId: row.appUserId ?? "",
        name: row.name,
        originalTransactionId: row.originalTransactionId,
        transactionId: row.transactionId ?? "",
        country: normalizeCountry(row.country ?? "unknown"),
        appVersion: (row.ver ?? "").trim(),
        productId: row.sku ?? "",
        periodType: (row.period ?? "").toLowerCase(),
        isTrialConversion: Number(row.isTrialConversion) === 1,
        isRefund,
        netProceeds: proceeds == null || !Number.isFinite(proceeds) ? null : isRefund ? -Math.abs(proceeds) : proceeds,
        eventTs,
        attributionTs: parseTs(row.attributionTs),
        installedAt: parseTs(row.installedAt),
        expiresAt: parseTs(row.expiresAt),
        purchasedAt: parseTs(row.purchasedAt),
      },
    ];
  });
}

function sessionWindow(startMs: number, endMs: number) {
  const to = Math.min(endMs, Date.now());
  const from = Math.max(startMs, to - 30 * DAY_MS);
  return {
    from,
    to,
    days: Math.max((to - from) / DAY_MS, 1 / 24),
  };
}

async function fetchSessionStarts(app: SuperwallAppConfig, fromMs: number, toMs: number): Promise<SessionRow[]> {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || fromMs >= toMs) return [];
  const windows = eventRepWindows(fromMs, toMs);
  const chunks = await Promise.allSettled(
    windows.map(([winStart, winEnd]) =>
      querySuperwall<{ id: string; appUserId: string; ts: string }>(
        `
SELECT
  id,
  appUserId,
  ts
FROM sw.events_rep
WHERE applicationId = ${app.applicationId}
  AND isSandbox = 0
  AND isDeleted = 0
  AND name = 'session_start'
  AND ts >= toDateTime64('${winStart}', 6, 'UTC')
  AND ts < toDateTime64('${winEnd}', 6, 'UTC')
  AND ts < now()
LIMIT 50001
FORMAT JSON
`.trim(),
        app.organizationId,
        app.apiKey,
      ),
    ),
  );
  const byId = new Map<string, SessionRow>();
  for (const chunk of chunks) {
    if (chunk.status !== "fulfilled") throw chunk.reason;
    if (chunk.value.length > 50000) throw new Error("Session data exceeds the current reporting limit.");
    for (const row of chunk.value) {
      const eventTs = parseTs(row.ts);
      if (row.id && row.appUserId && Number.isFinite(eventTs)) byId.set(row.id, { id: row.id, appUserId: row.appUserId, eventTs });
    }
  }
  return [...byId.values()];
}

function attributeMap(rows: { appUserId: string; key: string; value: string }[]) {
  const attributes = new Map<string, Record<string, string>>();
  for (const row of rows) {
    if (!row.appUserId || !row.key) continue;
    const current = attributes.get(row.appUserId) ?? {};
    // gp1 values are JSON: lowercasing destroys camelCase contract fields.
    current[row.key] = (row.value ?? "").trim();
    attributes.set(row.appUserId, current);
  }
  return attributes;
}

function countriesFromFacts(facts: AppFacts): MobileAppCountryRow[] {
  const points = new Map<string, MobileAppCountryRow>();
  const bump = (countryValue: string) => {
    const country = normalizeCountry(countryValue);
    const point = points.get(country) ?? { country, installs: 0, proceeds: 0, trials: 0, converted: 0, paid: 0 };
    points.set(country, point);
    return point;
  };
  for (const row of facts.installs) bump(row.country).installs += 1;

  const addOffer = createOfferAccumulator();
  const trackOffers = hasVersyProducts(facts.events);
  const offerProduct = offerProductResolver(facts.events);
  const trialIds = new Set<string>();
  const convertedIds = new Set<string>();
  const paidIds = new Set<string>();
  for (const event of facts.events) {
    if (event.eventTs < facts.startMs || event.eventTs >= facts.endMs) continue;
    const point = bump(event.country);
    const id = `${event.country}|${event.originalTransactionId}`;
    if (event.netProceeds != null && isMobileMoneyEvent(event)) {
      point.proceeds = roundMoney(point.proceeds + event.netProceeds);
      if (trackOffers) addOffer(point, { ...event, productId: offerProduct(event), netProceeds: roundMoney(event.netProceeds) });
    }
    if (event.name === "initial_purchase" && event.periodType === "trial" && !trialIds.has(id)) {
      trialIds.add(id);
      point.trials += 1;
    }
    if (event.name === "renewal" && event.isTrialConversion && !convertedIds.has(id)) {
      convertedIds.add(id);
      point.converted += 1;
    }
    if (isPaidEvent(event) && !paidIds.has(id)) {
      paidIds.add(id);
      point.paid += 1;
    }
  }
  return [...points.values()].sort((a, b) => b.installs - a.installs || b.proceeds - a.proceeds);
}

function plansFromFacts(facts: AppFacts): MobileAppPlanCountryRow[] {
  const points = new Map<string, MobileAppPlanCountryRow>();
  const installs = new Map(facts.installs
    .filter((row) => row.appUserId && inRange(row.installedAt, facts.startMs, facts.endMs))
    .map((row) => [row.appUserId, row]));
  for (const install of installs.values()) {
    const point = points.get(install.country) ?? {
      country: install.country, installs: 0, yearlySubs: 0, weeklySubs: 0,
      yearlyProceeds: 0, weeklyProceeds: 0,
    };
    point.installs++;
    points.set(install.country, point);
  }
  const seen = new Set<string>();
  for (const event of facts.events) {
    const install = installs.get(event.appUserId);
    if (!install || event.eventTs < install.installedAt) continue;
    if (event.netProceeds == null) continue;
    if (!isMobileMoneyEvent(event)) continue;
    const plan = planFromProductId(event.productId);
    if (plan !== "yearly" && plan !== "weekly") continue;
    const point = points.get(install.country)!;
    const id = `${event.appUserId}|${plan}`;
    if (event.netProceeds > 0 && !seen.has(id)) {
      seen.add(id);
      if (plan === "yearly") point.yearlySubs += 1;
      else point.weeklySubs += 1;
    }
    if (plan === "yearly") point.yearlyProceeds = roundMoney(point.yearlyProceeds + event.netProceeds);
    else point.weeklyProceeds = roundMoney(point.weeklyProceeds + event.netProceeds);
  }
  return [...points.values()].sort(
    (a, b) => b.yearlySubs + b.weeklySubs - (a.yearlySubs + a.weeklySubs),
  );
}

function retentionFromFacts(facts: AppFacts): MobileAppRetentionCountryRow[] {
  const now = Date.now();
  const installs = new Map(facts.installs
    .filter((row) => row.appUserId && inRange(row.installedAt, facts.startMs, facts.endMs))
    .map((row) => [row.appUserId, row]));
  const points = new Map<string, MobileAppRetentionCountryRow>();
  for (const install of installs.values()) {
    const point = points.get(install.country) ?? emptyRetentionRow(install.country);
    point.installs++;
    points.set(install.country, point);
  }
  const byTxn = new Map<string, { user: string; startedAt: number; productId: string; events: AttributedRow[] }>();
  for (const event of facts.events) {
    const install = installs.get(event.appUserId);
    if (!install || !event.originalTransactionId || event.eventTs < install.installedAt) continue;
    if (!["initial_purchase", "renewal", "cancellation"].includes(event.name) && !event.isRefund) continue;
    const current = byTxn.get(event.originalTransactionId) ?? {
      user: event.appUserId,
      productId: event.productId,
      startedAt: Number.POSITIVE_INFINITY,
      events: [],
    };
    if (event.name === "initial_purchase") {
      current.startedAt = Math.min(current.startedAt, event.eventTs);
      current.productId = event.productId;
    }
    current.events.push(event);
    byTxn.set(event.originalTransactionId, current);
  }
  for (const row of byTxn.values()) {
    if (!Number.isFinite(row.startedAt)) continue;
    const country = installs.get(row.user)!.country;
    const plan = planFromProductId(row.productId);
    const point = points.get(country)!;
    for (const [key, days] of [["d1", 1], ["d7", 7], ["d30", 30]] as const) {
      const checkpoint = row.startedAt + days * DAY_MS;
      if (checkpoint > now) continue;
      const groups = [point.overall, ...(plan === "yearly" ? [point.yearly] : plan === "weekly" ? [point.weekly] : [])];
      const retained = subscriptionActiveAt(row.events, checkpoint);
      for (const group of groups) {
        group[key].eligible++;
        if (retained) group[key].retained++;
      }
    }
  }
  return [...points.values()].sort((a, b) => b.overall.d1.eligible - a.overall.d1.eligible);
}

function glowExperiments(facts: AppFacts): MobileAppExperiment[] {
  return [
    glowPaywallMigrationExperiment({ ...facts,
      installs: facts.migrationHistory?.installs ?? facts.installs,
      events: facts.migrationHistory?.events ?? facts.events,
    }),
    attributeExperiment(facts, {
      id: "glow-yearly-price",
      title: "Yearly price A/B test",
      subtitle: "$49.99 vs $59.99",
      attributeKeys: ["yearly_product"],
      variants: [
        {
          key: "annual",
          label: "$49.99",
          attributes: { yearly_product: "com.arthurbuildsstuff.glow.annual" },
        },
        {
          key: "pro_yearly",
          label: "$59.99",
          attributes: { yearly_product: "com.arthurbuildsstuff.glow.pro.yearly" },
        },
      ],
      scoreMetrics: ["appu", "download_paid"],
      showTrials: true,
    }),
    glowOnboardingExperiment(facts),
  ];
}

function glowOnboardingExperiment(facts: AppFacts): MobileAppExperiment {
  return attributeExperiment(facts, {
    id: "glow-onboarding-copy",
    title: "Historical IAM vs Copy",
    subtitle: "Retired wording comparison",
    attributeKeys: ["onboarding_variant"],
    variants: [
      { key: "iam", label: "IAM", attributes: { onboarding_variant: "iam" } },
      { key: "copy", label: "Copy", attributes: { onboarding_variant: "copy" } },
    ],
    scoreMetrics: ["appu", "download_paid"],
    showTrials: true,
    showCompletion: true,
  });
}

function versyExperiments(facts: AppFacts): MobileAppExperiment[] {
  const yearlyPrices = VERSY_YEARLY_PRICES;
  const audienceFacts = (audience: ReturnType<typeof versyOnboardingAudience>): AppFacts => ({
    ...facts,
    installs: facts.installs.filter((row) => versyOnboardingAudience(row.country, facts.attributes.get(row.appUserId)) === audience),
  });
  const widgetFacts = { ...facts, installs: facts.installs.filter((row) =>
    ["bible_widget", "bible_widget_shorter"].includes(facts.attributes.get(row.appUserId)?.onboarding_variant ?? "")
    && isVersyYearlyPriceAssignment(facts.attributes.get(row.appUserId))) };
  const onboardingVariants = [
    { key: "bible_widget", label: "Bible Widget" },
    { key: "bible_widget_shorter", label: "Bible Widget Shorter" },
    { key: "scroll_the_bible", label: "Bible Scroll" },
  ].map(({ key, label }) => ({ key, label,
    attributes: { onboarding_experiment_id: "scroll_the_bible_v1", onboarding_variant: key } }));
  const currentOnboarding: AttributeExperimentDefinition = {
    id: "versy-scroll-the-bible-v1", title: "Historical onboarding · Widget / Shorter / Scroll",
    subtitle: "Saved v1 assignments · excludes Mexico and uncertain countries",
    attributeKeys: ["onboarding_experiment_id", "onboarding_variant"],
    variants: onboardingVariants, scoreMetrics: ["appu", "download_paid"],
    showTrials: true, showCompletion: true, completionLabel: "Paywall reached",
    completionCheck: versyOnboardingPaywallReached,
    includeSessions: true, sessionAudience: "all_installs", countAssignedUsers: true,
    showSessions: true, sessionsLabel: "Avg sessions / day",
  };
  return [
    attributeExperiment(facts, {
      ...currentOnboarding, id: VERSY_VERSO_EXPERIMENT, title: "Verso onboarding",
      subtitle: `All countries · ${VERSY_VERSO_ALLOCATION}`,
      variants: VERSY_VERSO_ROUTES.map(({ key, label }) => ({ key, label,
        attributes: { onboarding_experiment_id: VERSY_VERSO_EXPERIMENT, onboarding_variant: key } })),
    }),
    attributeExperiment(facts, {
      ...currentOnboarding, id: VERSY_WIDGET_LEARN_EXPERIMENT, title: "Historical onboarding · Full Learn",
      subtitle: `All countries · ${VERSY_WIDGET_LEARN_ALLOCATION}`,
      variants: VERSY_WIDGET_LEARN_ROUTES.map(({ key, label }) => ({ key, label,
        attributes: { onboarding_experiment_id: VERSY_WIDGET_LEARN_EXPERIMENT, onboarding_variant: key } })),
    }),
    attributeExperiment(facts, {
      ...currentOnboarding, id: VERSY_WIDGET_ONBOARDING_EXPERIMENT, title: "Full vs Short Widget onboarding",
      subtitle: "Historical 50/50 · saved assignments",
      variants: VERSY_WIDGET_ROUTES.map(({ key, label }) => ({ key, label,
        attributes: { onboarding_experiment_id: VERSY_WIDGET_ONBOARDING_EXPERIMENT, onboarding_variant: key } })),
    }),
    versyNoteExperiment(facts),
    attributeExperiment(facts, {
      ...currentOnboarding, id: "versy-scroll-the-bible-v3", title: "Historical Scroll onboarding · Current / Animations / Videos",
      subtitle: "Former equal-thirds split and hard vs soft access test",
      variants: VERSY_ONBOARDING_V2_VARIANTS.filter((v) => v.key !== "bible_widget_shorter").map((v) => ({
        ...v, attributes: { ...v.attributes, onboarding_experiment_id: VERSY_SCROLL_ONBOARDING_EXPERIMENT },
      })),
    }),
    { ...attributeExperiment(facts, {
        ...currentOnboarding, id: VERSY_ONBOARDING_REPORT,
        title: "Historical onboarding · Bible Short vs three Scroll variants",
        subtitle: "Bible Short 33.33% · Current / Animations / Videos 22.22% each · all countries",
        variants: VERSY_ONBOARDING_V2_VARIANTS,
      }),
      planningNote: "Historical scroll_the_bible_v2 assignments. Paywall reached measures the final screen. APPU includes non-payers.",
    },
    { ...attributeExperiment(audienceFacts("comparison"), currentOnboarding),
      planningNote: "Historical v1 equal-thirds assignments only. New v2 assignments are reported separately. Earlier saved assignments retain their original variants. Mexico and uncertain countries are reported separately. Country uses matching install and reported geo values; the app does not yet save immutable assignment geography. Paywall reached measures the final onboarding screen. Avg sessions / day is sessions per user per observed day since install, including free users and zero-session users; unavailable data shows a dash." },
    ...(["mexico", "unknown"] as const).map((audience) => ({
      ...attributeExperiment(audienceFacts(audience), { ...currentOnboarding,
        id: `versy-scroll-the-bible-v1-${audience}`,
        title: audience === "mexico" ? "Bible Scroll · Mexico (forced assignment)" : "Bible Scroll · Uncertain country",
        scoreMetrics: [],
      }), randomized: false,
      planningNote: audience === "mexico"
        ? "This historical cohort used an automatic Bible Scroll assignment in Mexico. Descriptive results only."
        : "Missing or conflicting country data. Descriptive results only; excluded from the randomized comparison.",
    })),
    attributeExperiment(facts, {
      id: "versy-bible-widget-shorter-v1",
      title: "Historical onboarding · Widget vs Shorter",
      subtitle: "Bible widget vs Bible widget shorter · 50/50",
      attributeKeys: ["onboarding_experiment_id", "onboarding_variant"],
      variants: [
        { key: "bible_widget", label: "Bible widget",
          attributes: { onboarding_experiment_id: "bible_widget_shorter_v1", onboarding_variant: "bible_widget" } },
        { key: "bible_widget_shorter", label: "Bible widget shorter",
          attributes: { onboarding_experiment_id: "bible_widget_shorter_v1", onboarding_variant: "bible_widget_shorter" } },
      ],
      scoreMetrics: ["appu", "download_paid"],
      showTrials: true,
      showCompletion: true,
      includeSessions: true, sessionAudience: "all_installs", countAssignedUsers: true,
      showSessions: true, sessionsLabel: "Avg sessions / day",
    }),
    attributeExperiment(widgetFacts, {
      id: "versy-yearly-paywall-access-v1",
      title: "Historical Widget paywall · Soft vs Hard",
      subtitle: "Retired access test · updated app uses 100% hard · older client records only",
      attributeKeys: ["onboarding_paywall_experiment_id", "onboarding_paywall_access_variant"],
      variants: [
        { key: "dismissible", label: "Yearly · Soft",
          attributes: { onboarding_paywall_experiment_id: "versy_yearly_paywalls_v1", onboarding_paywall_access_variant: "dismissible" } },
        { key: "hard", label: "Yearly · Hard",
          attributes: { onboarding_paywall_experiment_id: "versy_yearly_paywalls_v1", onboarding_paywall_access_variant: "hard" } },
      ],
      scoreMetrics: ["appu", "download_paid"],
      showTrials: true,
      showCompletion: true,
    }),
    attributeExperiment(facts, {
      id: "versy-scroll-benefits-v1",
      title: "Bible Scroll · Benefits screen",
      subtitle: "Historical 50/50 comparison · Scroll with and without benefits",
      attributeKeys: ["scroll_benefits_experiment_id", "scroll_benefits_variant", "scroll_benefits_allocation"],
      variants: [
        { key: "control", label: "Current flow", attributes: {
          onboarding_variant: "scroll_the_bible", versy_tracking_environment: "production",
          scroll_benefits_experiment_id: "versy_scroll_benefits_v1", scroll_benefits_variant: "control", scroll_benefits_allocation: "50_50",
        } },
        { key: "benefits", label: "Added benefits screen", attributes: {
          onboarding_variant: "scroll_the_bible", versy_tracking_environment: "production",
          scroll_benefits_experiment_id: "versy_scroll_benefits_v1", scroll_benefits_variant: "benefits", scroll_benefits_allocation: "50_50",
        } },
      ],
      countAssignedUsers: true, showUsers: true,
      scoreMetrics: ["appu", "download_paid"], showTrials: true,
      showCompletion: true, completionLabel: "Paywall reached", completionCheck: versyOnboardingPaywallReached,
    }),
    attributeExperiment(facts, {
      id: "versy-yearly-price-v3",
      title: "Historical yearly price A/B test",
      subtitle: "Retired $39.99 / $49.99 split · fixed $49.99 rollout excluded",
      assignmentCheck: isVersyYearlyPriceAssignment,
      attributeKeys: ["yearly_price_experiment_id", "yearly_price_product_id", "yearly_price_allocation"],
      variants: yearlyPrices.map(({ key, label, productID }) => ({
        key, label,
        attributes: { yearly_price_product_id: productID },
      })),
      scoreMetrics: ["appu", "download_paid"],
      showTrials: true,
    }),
    attributeExperiment(widgetFacts, {
      id: "versy-yearly-paywall-configuration-v3",
      title: "Historical Widget paywall combinations",
      subtitle: "Retired access × price test · fixed hard / $49.99 rollout excluded",
      assignmentCheck: isVersyYearlyPriceAssignment,
      attributeKeys: ["paywall_configuration_experiment_id", "paywall_configuration_variant", ...VERSY_YEARLY_PRICE_ATTRIBUTE_KEYS],
      variants: ["dismissible", "hard"].flatMap((access) => yearlyPrices.map(({ key, label, productID }) => ({
        key: `yearly_only|${access}|${key}`,
        label: `Yearly · ${access === "hard" ? "Hard" : "Soft"} · ${label}`,
        attributes: { paywall_configuration_experiment_id: ["versy_yearly_paywall_configuration_v3", "versy_yearly_paywall_configuration_v4"],
          paywall_configuration_variant: `yearly_only|${access}|${productID}` },
      }))),
      scoreMetrics: ["appu", "download_paid"],
      showTrials: true,
    }),
  ];
}

function pokyExperiments(facts: AppFacts): MobileAppExperiment[] {
  const scopedFacts = { ...facts, startMs: pokyExperimentStart(facts.startMs) };
  return [
    attributeExperiment(scopedFacts, {
      id: "poky-plan-design-combinations",
      title: "Historical plan intro × plan design",
      subtitle: "Original Plan A / Plan B · four 25% cohorts · preserved across upgrades",
      attributeKeys: ["onboarding_plan_variant", "onboarding_plan_design_variant"],
      variants: [
        { key: "animated_plan_a", label: "Animated plan intro + Plan A", attributes: { onboarding_plan_variant: "animated_plan", onboarding_plan_allocation: "50_50", onboarding_plan_design_variant: "plan_a", onboarding_plan_design_allocation: "50_50" } },
        { key: "animated_plan_b", label: "Animated plan intro + Plan B", attributes: { onboarding_plan_variant: "animated_plan", onboarding_plan_allocation: "50_50", onboarding_plan_design_variant: "plan_b", onboarding_plan_design_allocation: "50_50" } },
        { key: "no_intro_plan_a", label: "No intro + Plan A", attributes: { onboarding_plan_variant: "control", onboarding_plan_allocation: "50_50", onboarding_plan_design_variant: "plan_a", onboarding_plan_design_allocation: "50_50" } },
        { key: "no_intro_plan_b", label: "No intro + Plan B", attributes: { onboarding_plan_variant: "control", onboarding_plan_allocation: "50_50", onboarding_plan_design_variant: "plan_b", onboarding_plan_design_allocation: "50_50" } },
      ],
      scoreMetrics: ["appu_d7", "appu_d14"],
      showRetention: true,
    }),
    attributeExperiment(scopedFacts, {
      id: POKY_PLAN_DESIGN_V2_ID,
      title: "Historical plan intro × Plan B v2",
      subtitle: "Retired Plan A 20% / Plan B v2 80% split · each with or without intro",
      attributeKeys: ["onboarding_plan_variant", ...POKY_PLAN_DESIGN_V2_ATTRIBUTE_KEYS],
      variants: POKY_PLAN_DESIGN_V2_VARIANTS,
      scoreMetrics: ["appu_d7", "appu_d14"],
      showRetention: true,
    }),
    pokyTrialOfferExperiment({ ...scopedFacts,
      installs: facts.migrationHistory?.installs ?? scopedFacts.installs,
      events: facts.migrationHistory?.events ?? scopedFacts.events,
    }),
    attributeExperiment(scopedFacts, {
      id: "poky-animated-plan",
      title: "Animated plan A/B test",
      subtitle: "Control vs Animated plan · fresh 50/50 assignments",
      attributeKeys: ["onboarding_plan_variant"],
      variants: [
        { key: "control", label: "Control", attributes: { onboarding_plan_variant: "control", onboarding_plan_allocation: "50_50" } },
        { key: "animated_plan", label: "Animated plan", attributes: { onboarding_plan_variant: "animated_plan", onboarding_plan_allocation: "50_50" } },
      ],
      scoreMetrics: ["appu_d7", "appu_d14"],
      showRetention: true,
    }),
  ];
}

function attributeExperiment(facts: AppFacts, definition: AttributeExperimentDefinition): MobileAppExperiment {
  const variants = definition.variants.map((variant) => emptyExperimentVariant(variant.key, variant.label));
  const languageVariants = Object.fromEntries(["en", "es", "de", "fr"].map((language) => [
    language,
    definition.variants.map((variant) => emptyExperimentVariant(variant.key, variant.label)),
  ]));
  const variantIndexFor = (attrs: Record<string, string> | undefined) => {
    if (!attrs || (definition.assignmentCheck && !definition.assignmentCheck(attrs))) return null;
    if (definition.id === "glow-onboarding-copy" && (attrs[GLOW_ONBOARDING_KEY] !== undefined || attrs[GLOW_ONBOARDING_COPY_KEY] !== undefined || attrs[GLOW_ONBOARDING_LEGACY_KEY] !== undefined)) return null;
    if (definition.id.startsWith("poky-") && attrs.poky_tracking_environment !== "production") return null;
    if (definition.id.startsWith("versy-") && attrs.versy_tracking_environment === "development") return null;
    const matched = definition.variants.find((variant) =>
      Object.entries(variant.attributes).every(([key, value]) => {
        const actual = (attrs[key] ?? "").trim().toLowerCase();
        return Array.isArray(value) ? value.includes(actual) : actual === value;
      }),
    );
    return matched ? definition.variants.indexOf(matched) : null;
  };
  const now = Date.now();
  const cohortStartMs = definition.id.startsWith("glow-") ? glowExperimentStart(facts.startMs) : facts.startMs;
  const eligibleInstalls = new Map(facts.installs
    .filter((row) => row.appUserId && inRange(row.installedAt, cohortStartMs, facts.endMs))
    .map((row) => [row.appUserId, row]));
  const eligibleAppUserIds = new Set(eligibleInstalls.keys());
  const countryByUser = new Map<string, string>();
  const languageByUser = new Map<string, string>();
  const activity = definition.includeSessions && facts.sessionDataAvailable
    ? definition.sessionAudience === "all_installs"
      ? onboardingSessionActivity([...eligibleInstalls.values()], facts.sessions, facts.sessionFromMs, facts.sessionToMs)
      : paidSubscriptionActivity(facts.events, facts.sessions, facts.sessionFromMs, facts.sessionToMs)
    : null;
  for (const row of facts.installs) {
    countryByUser.set(row.appUserId, row.country);
    languageByUser.set(row.appUserId, experimentLanguage(row.language));
  }
  const targetsFor = (appUserId: string, attrs: Record<string, string> | undefined) => {
    const index = variantIndexFor(attrs);
    if (index == null) return [];
    const language = languageByUser.get(appUserId);
    return [variants[index], ...(language ? [languageVariants[language][index]] : [])];
  };
  const addForUser = (appUserId: string, attrs: Record<string, string> | undefined, metrics: Partial<MobileAppExperimentSlice> & { country: string }) => {
    for (const target of targetsFor(appUserId, attrs)) addExperimentMetrics(target, metrics);
  };

  if (definition.countAssignedUsers) {
    for (const [appUserId, attrs] of facts.attributes) {
      if (!eligibleAppUserIds.has(appUserId)) continue;
      addForUser(appUserId, attrs, {
        country: countryByUser.get(appUserId) ?? "unknown",
        users: 1,
        sessionUserDays: activity?.get(appUserId)?.sessionUserDays ?? 0,
      });
    }
  }

  for (const row of eligibleInstalls.values()) {
    const attrs = facts.attributes.get(row.appUserId);
    addForUser(row.appUserId, attrs, {
      country: row.country,
      installs: 1,
      completed: definition.showCompletion && (definition.completionCheck ?? isOnboardingComplete)(attrs) ? 1 : 0,
      installsD7: row.installedAt + 7 * DAY_MS <= now ? 1 : 0,
      installsD14: row.installedAt + 14 * DAY_MS <= now ? 1 : 0,
      installsD30: row.installedAt + 30 * DAY_MS <= now ? 1 : 0,
    });
  }

  if (definition.includeSessions) {
    for (const [appUserId, row] of activity ?? []) {
      if (!eligibleAppUserIds.has(appUserId)) continue;
      addForUser(appUserId, facts.attributes.get(appUserId), {
        country: countryByUser.get(appUserId) ?? "unknown",
        sessions: row.sessions,
      });
    }
  }

  const addOffer = createOfferAccumulator();
  const trackOffers = definition.id.startsWith("versy");
  const offerProduct = offerProductResolver(facts.events);
  const seenTrial = new Set<string>();
  const seenConverted = new Set<string>();
  const seenPaid = new Set<string>();
  for (const event of facts.events) {
    const install = matchedCohortInstall(eligibleInstalls, event, now);
    if (!install) continue;
    const targets = targetsFor(event.appUserId, facts.attributes.get(event.appUserId));
    if (!targets.length) continue;
    const country = install.country;
    const id = event.appUserId;
    if (inRange(event.eventTs, facts.startMs, facts.endMs)) {
      addOutcomeMetrics(targets, event, country, id, seenTrial, seenConverted, seenPaid);
    }
    if (event.netProceeds != null && isMobileMoneyEvent(event)) {
      const cohortStart = install.installedAt;
      for (const target of targets) {
        addExperimentMetrics(target, {
          country,
          proceeds: event.netProceeds,
          proceedsD7: tenureProceeds(cohortStart, event.eventTs, now, 7, event.netProceeds),
          proceedsD14: tenureProceeds(cohortStart, event.eventTs, now, 14, event.netProceeds),
          proceedsD30: tenureProceeds(cohortStart, event.eventTs, now, 30, event.netProceeds),
        });
      }
    }
    if (trackOffers && (isMobileMoneyEvent(event) || event.isRefund)) for (const target of targets) {
      const cohortStart = install.installedAt;
      for (const slice of [target, target.countries[normalizeCountry(country)]]) {
        const offer = { ...event, productId: offerProduct(event), netProceeds: event.netProceeds == null ? null : roundMoney(event.netProceeds) };
        addOffer(slice, offer);
        if (cohortStart + 7 * DAY_MS <= now && event.eventTs <= cohortStart + 7 * DAY_MS) addOffer(slice.offersD7 ??= {}, offer);
        if (cohortStart + 14 * DAY_MS <= now && event.eventTs <= cohortStart + 14 * DAY_MS) addOffer(slice.offersD14 ??= {}, offer);
      }
    }
  }

  if (definition.showRetention) {
    const byTxn = subscriptionStarts(facts.events, cohortStartMs, facts.endMs);
    for (const row of byTxn.values()) {
      if (!row.appUserId || !eligibleAppUserIds.has(row.appUserId)) continue;
      addForUser(row.appUserId, facts.attributes.get(row.appUserId), {
        country: eligibleInstalls.get(row.appUserId)!.country,
        ...retentionMetrics(row.startedAt, row.events, now),
      });
    }
  }

  const realized = realizedAppuByUser([...eligibleInstalls.values()].map((install) =>
    realizedAppuMember(install, facts.attributes.get(install.appUserId), undefined, now)), facts.events, now);
  for (const variant of [...variants, ...Object.values(languageVariants).flat()]) {
    variant.realizedAppu = emptyRealizedAppu();
    for (const country of Object.values(variant.countries)) country.realizedAppu = emptyRealizedAppu();
  }
  for (const install of eligibleInstalls.values()) for (const target of targetsFor(install.appUserId, facts.attributes.get(install.appUserId))) {
    mergeRealizedAppu(target, { realizedAppu: realized.get(install.appUserId) });
    const country = target.countries[normalizeCountry(install.country)];
    if (country) mergeRealizedAppu(country, { realizedAppu: realized.get(install.appUserId) });
  }

  return {
    id: definition.id,
    paidUsersOnly: definition.paidUsersOnly,
    title: definition.title,
    subtitle: definition.subtitle,
    scoreMetrics: definition.scoreMetrics,
    showRetention: definition.showRetention,
    showTrials: definition.showTrials,
    showCompletion: definition.showCompletion,
    completionLabel: definition.completionLabel,
    showUsers: definition.showUsers,
    showSessions: definition.showSessions,
    sessionsLabel: definition.sessionsLabel,
    sessionsAvailable: definition.includeSessions ? facts.sessionDataAvailable : undefined,
    showInstalls: definition.showInstalls,
    showPaid: definition.showPaid,
    showDownloadPaid: definition.showDownloadPaid,
    sessionDays: definition.includeSessions ? facts.sessionDays : undefined,
    elapsedDays: Math.max(1, (Math.min(now, facts.endMs) - cohortStartMs) / DAY_MS),
    variants,
    languageVariants,
  };
}

function experimentLanguage(value: string) {
  const language = value.trim().toLowerCase().split(/[-_]/)[0];
  return ["es", "de", "fr"].includes(language) ? language : "en";
}

function addOutcomeMetrics(
  target: MobileAppExperimentVariant | MobileAppExperimentVariant[],
  event: AttributedRow,
  country: string,
  id: string,
  seenTrial: Set<string>,
  seenConverted: Set<string>,
  seenPaid: Set<string>,
) {
  const targets = Array.isArray(target) ? target : [target];
  if (event.name === "initial_purchase" && event.periodType === "trial" && !seenTrial.has(id)) {
    seenTrial.add(id);
    for (const row of targets) addExperimentMetrics(row, { country, trials: 1 });
  }
  if (event.name === "renewal" && event.isTrialConversion && !seenConverted.has(id)) {
    seenConverted.add(id);
    for (const row of targets) addExperimentMetrics(row, { country, converted: 1 });
  }
  if (event.netProceeds != null && event.netProceeds > 0 && isMobileMoneyEvent(event) && !seenPaid.has(id)) {
    seenPaid.add(id);
    for (const row of targets) addExperimentMetrics(row, { country, paid: 1 });
  }
}

function subscriptionStarts(events: AttributedRow[], startMs: number, endMs: number) {
  const byTxn = new Map<
    string,
    { appUserId: string; startedAt: number; events: AttributedRow[] }
  >();
  for (const event of events) {
    if (!["initial_purchase", "renewal", "cancellation"].includes(event.name) && !event.isRefund) continue;
    const current = byTxn.get(event.originalTransactionId) ?? {
      appUserId: event.appUserId,
      startedAt: Number.POSITIVE_INFINITY,
      events: [],
    };
    if (event.appUserId) current.appUserId = event.appUserId;
    if (event.name === "initial_purchase") current.startedAt = Math.min(current.startedAt, event.eventTs);
    current.events.push(event);
    byTxn.set(event.originalTransactionId, current);
  }
  for (const [key, row] of byTxn) {
    if (row.startedAt < startMs || row.startedAt >= endMs) byTxn.delete(key);
  }
  return byTxn;
}

function retentionMetrics(startedAt: number, events: AttributedRow[], now: number) {
  const metrics: Partial<MobileAppExperimentSlice> = {};
  for (const [key, days] of [
    ["D7", 7],
    ["D14", 14],
    ["D30", 30],
  ] as const) {
    const checkpoint = startedAt + days * DAY_MS;
    if (checkpoint > now) continue;
    metrics[`eligible${key}`] = 1;
    metrics[`retained${key}`] = subscriptionActiveAt(events, checkpoint) ? 1 : 0;
  }
  return metrics;
}

function tenureProceeds(
  cohortStart: number,
  eventTs: number,
  now: number,
  days: number,
  proceeds: number,
) {
  if (!Number.isFinite(cohortStart) || cohortStart + days * DAY_MS > now) return 0;
  return eventTs <= cohortStart + days * DAY_MS ? proceeds : 0;
}

function eventRepWindows(fromMs: number, toMs: number) {
  const windows: [string, string][] = [];
  let cursor = fromMs;
  while (cursor < toMs) {
    const next = Math.min(cursor + 7 * DAY_MS, toMs);
    // ClickHouse toDateTime64 rejects ISO `T`/`Z` timestamps.
    windows.push([clickhouseDate(new Date(cursor)), clickhouseDate(new Date(next))]);
    cursor = next;
  }
  return windows;
}

function emptyRetentionRow(country: string): MobileAppRetentionCountryRow {
  const slice = (): RetentionSlice => ({ eligible: 0, retained: 0 });
  return {
    country,
    installs: 0,
    overall: { d1: slice(), d7: slice(), d30: slice() },
    yearly: { d1: slice(), d7: slice(), d30: slice() },
    weekly: { d1: slice(), d7: slice(), d30: slice() },
  };
}

function planFromProductId(productId: string | null) {
  const value = (productId ?? "").toLowerCase();
  if (value.includes("week")) return "weekly";
  if (value.includes("year") || value.includes("annual")) return "yearly";
  return "other";
}

function emptyExperimentVariant(key: string, label: string): MobileAppExperimentVariant {
  return { key, label, ...emptyExperimentSlice(), countries: {} };
}

function emptyExperimentSlice(): MobileAppExperimentSlice {
  return {
    users: 0,
    sessions: 0,
    sessionUserDays: 0,
    installs: 0,
    completed: 0,
    trials: 0,
    converted: 0,
    paid: 0,
    proceeds: 0,
    installsD7: 0,
    proceedsD7: 0,
    eligibleD7: 0,
    retainedD7: 0,
    installsD14: 0,
    proceedsD14: 0,
    eligibleD14: 0,
    retainedD14: 0,
    installsD30: 0,
    proceedsD30: 0,
    eligibleD30: 0,
    retainedD30: 0,
  };
}

function addExperimentMetrics(
  target: MobileAppExperimentVariant,
  row: Partial<MobileAppExperimentSlice> & { country?: string },
) {
  const next = emptyExperimentSlice();
  for (const key of Object.keys(next) as (Exclude<keyof MobileAppExperimentSlice, "offerBreakdown" | "offersD7" | "offersD14" | "realizedAppu" | "day8">)[]) {
    next[key] = Number(row[key] ?? 0);
  }
  target.users += next.users;
  target.sessions += next.sessions;
  target.sessionUserDays = (target.sessionUserDays ?? 0) + (next.sessionUserDays ?? 0);
  target.installs += next.installs;
  target.completed += next.completed;
  target.trials += next.trials;
  target.converted += next.converted;
  target.paid += next.paid;
  target.proceeds = roundMoney(target.proceeds + next.proceeds);
  target.installsD7 += next.installsD7;
  target.proceedsD7 = roundMoney(target.proceedsD7 + next.proceedsD7);
  target.eligibleD7 += next.eligibleD7;
  target.retainedD7 += next.retainedD7;
  target.installsD14 += next.installsD14;
  target.proceedsD14 = roundMoney(target.proceedsD14 + next.proceedsD14);
  target.eligibleD14 += next.eligibleD14;
  target.retainedD14 += next.retainedD14;
  target.installsD30 += next.installsD30;
  target.proceedsD30 = roundMoney(target.proceedsD30 + next.proceedsD30);
  target.eligibleD30 += next.eligibleD30;
  target.retainedD30 += next.retainedD30;
  const country = normalizeCountry(row.country ?? "unknown");
  const bucket = target.countries[country] ?? emptyExperimentSlice();
  addExperimentMetricsToSlice(bucket, next);
  target.countries[country] = bucket;
}

function addExperimentMetricsToSlice(target: MobileAppExperimentSlice, next: MobileAppExperimentSlice) {
  target.users += next.users;
  target.sessions += next.sessions;
  target.sessionUserDays = (target.sessionUserDays ?? 0) + (next.sessionUserDays ?? 0);
  target.installs += next.installs;
  target.completed += next.completed;
  target.trials += next.trials;
  target.converted += next.converted;
  target.paid += next.paid;
  target.proceeds = roundMoney(target.proceeds + next.proceeds);
  target.installsD7 += next.installsD7;
  target.proceedsD7 = roundMoney(target.proceedsD7 + next.proceedsD7);
  target.eligibleD7 += next.eligibleD7;
  target.retainedD7 += next.retainedD7;
  target.installsD14 += next.installsD14;
  target.proceedsD14 = roundMoney(target.proceedsD14 + next.proceedsD14);
  target.eligibleD14 += next.eligibleD14;
  target.retainedD14 += next.retainedD14;
  target.installsD30 += next.installsD30;
  target.proceedsD30 = roundMoney(target.proceedsD30 + next.proceedsD30);
  target.eligibleD30 += next.eligibleD30;
  target.retainedD30 += next.retainedD30;
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function isPaidEvent(event: AttributedRow) {
  return (
    event.netProceeds != null && event.netProceeds > 0 && (
      (event.name === "initial_purchase" && event.periodType !== "trial") ||
      (event.name === "renewal" && event.isTrialConversion)
    )
  );
}

function isOnboardingComplete(attrs: Record<string, string> | undefined) {
  return [attrs?.widget_screen_seen, attrs?.bible_widget_widget_screen_seen]
    .some((value) => value === "true" || value === "1");
}

function inRange(value: number, startMs: number, endMs: number) {
  return Number.isFinite(value) && value >= startMs && value < endMs;
}

function mergeTrend(
  downloads: { bucket: Date; downloads: number }[],
  revenue: { bucket: Date; revenue: number }[],
  trials: { bucket: Date; trials: number }[],
  paid: { bucket: Date; paid: number }[],
): MobileAppTrendPoint[] {
  const points = new Map<number, MobileAppTrendPoint>();
  for (const row of downloads) {
    points.set(row.bucket.getTime(), { bucket: row.bucket, downloads: row.downloads, revenue: 0, trials: 0, paid: 0 });
  }
  for (const row of revenue) {
    const timestamp = row.bucket.getTime();
    const point = points.get(timestamp) ?? { bucket: row.bucket, downloads: 0, revenue: 0, trials: 0, paid: 0 };
    point.revenue += row.revenue;
    points.set(timestamp, point);
  }
  for (const row of trials) {
    const timestamp = row.bucket.getTime();
    const point = points.get(timestamp) ?? { bucket: row.bucket, downloads: 0, revenue: 0, trials: 0, paid: 0 };
    point.trials += row.trials;
    points.set(timestamp, point);
  }
  for (const row of paid) {
    const timestamp = row.bucket.getTime();
    const point = points.get(timestamp) ?? { bucket: row.bucket, downloads: 0, revenue: 0, trials: 0, paid: 0 };
    point.paid += row.paid;
    points.set(timestamp, point);
  }
  return [...points.values()].sort((a, b) => a.bucket.getTime() - b.bucket.getTime());
}

function trialTrendFromFacts(facts: AppFacts, period: Period) {
  const firstTrialByTransaction = new Map<string, number>();
  for (const event of facts.events) {
    if (
      event.eventTs < facts.startMs ||
      event.eventTs >= facts.endMs ||
      event.name !== "initial_purchase" ||
      event.periodType !== "trial"
    ) continue;
    const id = `${event.country}|${event.originalTransactionId}`;
    const current = firstTrialByTransaction.get(id);
    if (current === undefined || event.eventTs < current) firstTrialByTransaction.set(id, event.eventTs);
  }

  const points = new Map<number, { bucket: Date; trials: number }>();
  for (const timestamp of firstTrialByTransaction.values()) {
    const bucket = trendBucket(new Date(timestamp), period);
    const key = bucket.getTime();
    const point = points.get(key) ?? { bucket, trials: 0 };
    point.trials += 1;
    points.set(key, point);
  }
  return [...points.values()];
}

function paidTrendFromFacts(facts: AppFacts, period: Period) {
  const firstPaidByTransaction = new Map<string, number>();
  for (const event of facts.events) {
    if (event.eventTs < facts.startMs || event.eventTs >= facts.endMs || !isPaidEvent(event)) continue;
    const id = `${event.country}|${event.originalTransactionId}`;
    const current = firstPaidByTransaction.get(id);
    if (current === undefined || event.eventTs < current) firstPaidByTransaction.set(id, event.eventTs);
  }

  const points = new Map<number, { bucket: Date; paid: number }>();
  for (const timestamp of firstPaidByTransaction.values()) {
    const bucket = trendBucket(new Date(timestamp), period);
    const key = bucket.getTime();
    const point = points.get(key) ?? { bucket, paid: 0 };
    point.paid += 1;
    points.set(key, point);
  }
  return [...points.values()];
}

function clickhouseDate(date: Date) {
  return date.toISOString().replace("T", " ").replace("Z", "");
}

function parseClickhouseDate(value: string) {
  return new Date(`${value.replace(" ", "T")}Z`);
}

function parseTs(value: string | null | undefined) {
  if (!value) return Number.NaN;
  const trimmed = value.trim();
  if (!trimmed) return Number.NaN;
  const normalized = trimmed.includes("T") ? trimmed : `${trimmed.replace(" ", "T")}Z`;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : Number.NaN;
}

function normalizeCountry(value: string) {
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : "unknown";
}

function logAnalytics(event: string, extra: Record<string, unknown>) {
  const log = process.env.NODE_ENV === "development" ? console.warn : console.error;
  log(event, extra);
}

export async function querySuperwall<T>(sql: string, organizationId: number, apiKey: string): Promise<T[]> {
  const url = `https://api.superwall.com/v2/organizations/${organizationId}/query`;
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await acquireQuerySlot();
    try {
      const response = await fetch(url, {
        method: "POST",
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: sql,
      });
      const body = await response.text();
      if (!response.ok) {
        const exception = body.match(/"exception"\s*:\s*"((?:\\.|[^"\\])*)"/)?.[1];
        throw new Error(
          exception
            ? `Superwall query returned ${response.status}: ${exception.slice(0, 240)}`
            : `Superwall query returned ${response.status}`,
        );
      }
      const parsed = JSON.parse(body) as { data?: T[]; exception?: string };
      if (parsed.exception) throw new Error(`Superwall query failed: ${parsed.exception.slice(0, 240)}`);
      return parsed.data ?? [];
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
    } finally {
      releaseQuerySlot();
    }
  }

  throw lastError ?? new Error("Superwall query failed");
}

function acquireQuerySlot() {
  if (activeQueries < MAX_QUERY_CONCURRENCY) {
    activeQueries += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    queryWaiters.push(() => {
      activeQueries += 1;
      resolve();
    });
  });
}

function releaseQuerySlot() {
  activeQueries = Math.max(0, activeQueries - 1);
  const next = queryWaiters.shift();
  if (next) next();
}
