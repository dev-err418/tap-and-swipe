import { versionCohortConversions } from "./version-cohort-conversions";
import { ASSIGNED_KEY, buildUserJourney, journeyVersion, type UserJourneyReport, type UserJourneyVariant } from "./user-journey";

export const SOUSOU_ANALYTICS_APP = {
  id: "sousou",
  name: "Sousou",
  iconUrl: "/community-icons/sousou.webp",
} as const;

const ENVIRONMENT = "sousou_tracking_environment";
const VARIANT_ATTRIBUTE = "onboarding_variant";
const screenSeen = (screen: string) => `sousou_onboarding_${screen}_screen_seen`;
const STARTED = screenSeen("welcome_spending");
const COMPLETED = "sousou_onboarding_completed";

// Match the current iOS Step.flow, with both pages of the welcome step.
const SOUSOU_VARIANT: UserJourneyVariant = {
  key: "personalized_plan_v3",
  label: "Personalized plan v3",
  steps: [
    ...[
      ["welcome_spending", "Welcome"], ["welcome_celebration", "Celebration"],
      ["envelopes", "Spending limits"], ["name", "Name"], ["focus", "Focus"], ["review", "Budgeting preview"],
      ["plan_intro", "Plan intro"], ["household", "Household"], ["housing", "Housing"], ["debt", "Debt"],
      ["transport", "Transport"], ["checkpoint", "Plan progress"], ["category", "Categories"],
      ["subscriptions", "Subscriptions"], ["occasional", "Occasional expenses"], ["reminders", "Reminders"],
      ["saving_purpose", "Savings goal"], ["saving_target", "Target amount"], ["saving_reassurance", "Reassurance"],
      ["savings_ideas", "Savings ideas"], ["savings_support", "Savings comparison"], ["review_support", "Testimonials"],
      ["building", "Building plan"], ["ready", "Plan ready"],
    ].map(([screen, label]) => ({ attribute: screenSeen(screen), label })),
    { attribute: COMPLETED, label: "Completed", completion: true },
  ],
};
export const SOUSOU_ANALYTICS_ATTRIBUTES = [ENVIRONMENT, VARIANT_ATTRIBUTE, ...SOUSOU_VARIANT.steps.map((step) => step.attribute)];

type Counts = { started: number; completed: number };
type VersionRow = Counts & {
  version: string;
  installs: number;
  trials: number;
  paid: number;
  paidRate: number | null;
  arpu: number | null;
};

export type SousouAnalyticsReport = {
  status: "ready" | "empty" | "setup_required" | "unavailable";
  onboarding: Counts;
  journey: UserJourneyReport | null;
  versions: VersionRow[];
  snapshotUpdatedAt?: string;
};

export function buildSousouAnalytics(
  installs: Parameters<typeof versionCohortConversions>[0],
  events: Parameters<typeof versionCohortConversions>[1],
  attributes: Parameters<typeof versionCohortConversions>[2],
  startMs: number,
  endMs: number,
  asOf: number,
): SousouAnalyticsReport {
  const firstInstalls = new Map<string, (typeof installs)[number]>();
  for (const install of installs) {
    const previous = firstInstalls.get(install.appUserId);
    if (install.appUserId && Number.isFinite(install.installedAt)
      && (!previous || install.installedAt < previous.installedAt)) {
      firstInstalls.set(install.appUserId, install);
    }
  }
  const cohort = [...firstInstalls.values()].filter((install) =>
    install.installedAt >= startMs && install.installedAt < endMs && install.installedAt <= asOf
    && attributes.get(install.appUserId)?.[ENVIRONMENT]?.trim().toLowerCase() === "production");

  const onboarding = { started: 0, completed: 0 };
  const countsByVersion = new Map<string, Counts>();
  const journeyCounts = new Map<string, number>();
  const isTrue = (value?: string) => value === "1" || value?.trim().toLowerCase() === "true";
  for (const install of cohort) {
    const values = attributes.get(install.appUserId);
    const completed = isTrue(values?.[COMPLETED]);
    if (!completed && !isTrue(values?.[STARTED])) continue;
    const version = journeyVersion(install.appVersion);
    const counts = countsByVersion.get(version) ?? { started: 0, completed: 0 };
    counts.started++;
    onboarding.started++;
    if (completed) {
      counts.completed++;
      onboarding.completed++;
    }
    countsByVersion.set(version, counts);
    if (values?.[VARIANT_ATTRIBUTE] === SOUSOU_VARIANT.key) {
      journeyCounts.set(ASSIGNED_KEY, (journeyCounts.get(ASSIGNED_KEY) ?? 0) + 1);
      for (const { attribute } of SOUSOU_VARIANT.steps) {
        if (attribute === STARTED || isTrue(values[attribute])) {
          journeyCounts.set(attribute, (journeyCounts.get(attribute) ?? 0) + 1);
        }
      }
    }
  }

  const conversions = versionCohortConversions(cohort, events, attributes, startMs, endMs, asOf);
  const versions = [...conversions].map(([version, { global }]): VersionRow => ({
    ...(countsByVersion.get(version) ?? { started: 0, completed: 0 }),
    version,
    installs: global.installs,
    trials: global.trials,
    paid: global.installPaid,
    paidRate: global.missingInstallMoney ? null : global.installPaid / global.installs,
    arpu: global.missingProceeds ? null : global.proceeds / global.installs,
  })).sort((a, b) => Number(a.version === "unknown") - Number(b.version === "unknown")
    || b.version.localeCompare(a.version, "en", { numeric: true }));

  const journey = buildUserJourney({
    title: "Onboarding completion",
    variantAttribute: VARIANT_ATTRIBUTE,
    showEmptyVariants: true,
    variants: [SOUSOU_VARIANT],
  }, [...journeyCounts].map(([key, users]) => ({ key, users, variant: SOUSOU_VARIANT.key })));
  return { status: versions.length ? "ready" : "empty", onboarding, journey, versions };
}
