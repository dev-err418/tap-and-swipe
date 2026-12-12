import type { VersionConversions } from "./version-cohort-conversions";
import type { ExperimentRun } from "./experiment-run";
import { versionParts } from "./app-version";
import { VERSY_VERSO_ALLOCATION, VERSY_VERSO_VARIANT, VERSY_WIDGET_LEARN_VARIANT } from "./versy-onboarding-routes";
export type UserJourneyStep = {
  attribute: string;
  label: string;
  /** A side path. Its count is not the baseline for the next screen. */
  branch?: boolean;
  /** The funnel ends here. Completion rate is this step's share of assigned installs. */
  paywall?: boolean;
  /** Explicit onboarding completion when it is tracked independently of the paywall. */
  completion?: boolean;
  /** Match `gp1_p_*` keys that end with this suffix. */
  attributeSuffix?: string;
  /** Match this exact attribute when its value is one of `attributeValues`. */
  attributeKey?: string;
  attributeValues?: string[];
};

export type UserJourneyVariant = {
  key: string;
  label: string;
  family?: string;
  steps: UserJourneyStep[];
};

export type UserJourneyDefinition = {
  title: string;
  variantAttribute: string;
  /** Old install versions could not record the screens in this journey. */
  minimumInstallVersion?: string;
  /** Require explicit tracking enrollment and build environment when available. */
  cohortAttributes?: Record<string, string>;
  showEmptyVariants?: boolean;
  note?: string;
  variants: UserJourneyVariant[];
};

export type UserJourneyStepResult = UserJourneyStep & {
  users: number;
  /** Users who reached this screen divided by assigned installs. */
  share: number;
};

export type UserJourneyVariantResult = {
  run?: ExperimentRun;
  conversions?: VersionConversions;
  key: string;
  label: string;
  family?: string;
  assigned: number;
  /** Completion or paywall reach divided by assigned installs. */
  completionShare: number;
  recorded: boolean;
  steps: UserJourneyStepResult[];
};

export type UserJourneyDrop = {
  attribute: string;
  lost: number;
  lostShare: number;
  branch: boolean;
};

export type JourneyVersionCohort = {
  run?: ExperimentRun;
  conversions?: VersionConversions;
  version: string;
  installs: number;
  tracked: number;
  variants: UserJourneyVariantResult[];
};

export type UserJourneyReport = {
  versions?: JourneyVersionCohort[];
  status: "ready" | "empty" | "unavailable" | "unsupported";
  title: string;
  variants: UserJourneyVariantResult[];
  note?: string;
};

const ASSIGNED_KEY = "__assigned__";
export const GLOW_NO_NOTE_ONBOARDING_INSTALL_VERSION = "1.8.8";

/** Screen attributes for the current IAM path and saved manifest-audio journeys. */
const glowScreens = (rows: [string, string, boolean?][]): UserJourneyStep[] => rows.map(([name, label, branch]) => ({
  attribute: `glow_journey_${name}_screen_seen`, label, ...(branch ? { branch: true } : {}),
}));

const GLOW_IAM_STEPS = glowScreens([
  ["welcome", "Welcome"],
  ["age", "Age"],
  ["first_name", "Name"],
  ["gender", "Gender"],
  ["relationship", "Relationship"],
  ["employment", "Employment"],
  ["definition", "Affirmations intro"],
  ["affirmation_familiarity", "Familiarity"],
  ["habit_helpers", "Habit helpers"],
  ["repetition_intro", "Repetition"],
  ["notifications", "Notifications"],
  ["notifications_denied", "Notifications denied", true],
  ["needs", "Feelings intro"],
  ["current_mood", "Mood"],
  ["mood_causes", "Mood causes"],
  ["confidence", "Encouragement"],
  ["mental_health", "Mental health"],
  ["barriers", "Barriers"],
  ["small_steps", "Small steps"],
  ["minutes", "Minutes"],
  ["streak_goal", "Streak goal"],
  ["streak_intro", "Streak preview"],
  ["future_outlook", "Future outlook"],
  ["manifestation", "Manifestation"],
  ["thoughts", "Thoughts"],
  ["benefits", "Benefits"],
  ["change", "Change"],
  ["topics", "Topics"],
  ["practice", "Practice"],
  ["app_icon", "App icon"],
  ["theme_background", "Theme"],
  ["areas_to_improve", "Improve"],
  ["letting_go", "Letting go"],
  ["confront", "Confront"],
  ["goals", "Goals"],
  ["glow_goals", "Make room for"],
  ["widget", "Widget"],
  ["trial_access", "Trial introduction"],
  ["trial_reminder", "Trial reminder"],
]);

const GLOW_MANIFEST_AUDIO_STEPS = glowScreens([
  ["welcome", "Welcome"],
  ["first_name", "Name"],
  ["glow_intro", "Meet Glow"],
  ["age", "Age"],
  ["gender", "Gender"],
  ["employment", "Employment"],
  ["relationship", "Relationship"],
  ["needs", "Feelings intro"],
  ["current_mood", "Mood"],
  ["mood_causes", "Mood causes"],
  ["confidence", "Encouragement"],
  ["mental_health", "Mental health"],
  ["barriers", "Barriers"],
  ["areas_to_improve", "Improve"],
  ["letting_go", "Letting go"],
  ["confront", "Confront"],
  ["glow_setup", "Dream transition"],
  ["future_outlook", "Future outlook"],
  ["change", "Change"],
  ["glow_goals", "Make room for"],
  ["goals", "Goals"],
  ["topics", "Topics"],
  ["resilience", "Personal summary"],
  ["affirmation_familiarity", "Familiarity"],
  ["definition", "Affirmations intro"],
  ["affirmation_preview", "Audio preview"],
  ["thoughts", "Thoughts"],
  ["manifestation", "Manifestation"],
  ["repetition_intro", "Repetition"],
  ["habit_helpers", "Habit helpers"],
  ["practice", "Practice"],
  ["small_steps", "Small steps"],
  ["minutes", "Minutes"],
  ["streak_goal", "Streak goal"],
  ["streak_intro", "Streak preview"],
  ["theme_background", "Theme"],
  ["app_icon", "App icon"],
  ["widget", "Widget"],
  ["notifications", "Notifications"],
  ["notifications_denied", "Notifications denied", true],
  ["trial_access", "Trial introduction"],
  ["trial_reminder", "Trial reminder"],
]);

function glowVariant(key: string, label: string, steps: UserJourneyStep[]): UserJourneyVariant {
  return { key, label, steps: [...steps,
    { attribute: "glow_journey_paywall_screen_seen", label: "Paywall", paywall: true },
    { attribute: "glow_journey_recovery_screen_seen", label: "Recovery offer", branch: true },
    { attribute: "glow_journey_completed", label: "Onboarding completed" },
  ] };
}

/** Bible widget order is WidgetStep declaration order. Attributes are bible_widget_<case>_screen_seen. */
const VERSY_WIDGET_STEPS: UserJourneyStep[] = [
  ["entry", "Entry"],
  ["age", "Age"],
  ["name", "Name"],
  ["gender", "Gender"],
  ["relationship", "Relationship"],
  ["faithTransition", "Faith intro"],
  ["familiarity", "Familiarity"],
  ["practice", "Practice"],
  ["closeness", "Closeness"],
  ["denomination", "Denomination"],
  ["preferencesTransition", "Preferences"],
  ["checkIn", "Check-in"],
  ["streakGoal", "Streak goal"],
  ["streakIntro", "Streak intro"],
  ["habit", "Habit"],
  ["notifications", "Notifications"],
  ["notificationsDenied", "Notifications denied", true],
  ["icon", "App icon"],
  ["theme", "Theme"],
  ["pathMessage", "Path"],
  ["journeyTransition", "Journey"],
  ["relationshipWithGod", "Relationship with God"],
  ["widget", "Widget"],
  ["feeling", "Feeling"],
  ["feelingReason", "Feeling reasons"],
  ["struggles", "Struggles"],
  ["gratitude", "Gratitude"],
  ["futureTransition", "Future"],
  ["futureGoal", "Future goal"],
  ["improve", "Improve"],
  ["versePrayerTransition", "Verse"],
  ["reviews", "Reviews"],
  ["teamNote", "Team note (optional)", true],
  ["premiumIntro", "Premium"],
  ["animatedBenefits", "Animated benefits", true],
  ["trialReminder", "Trial reminder"],
  ["paywall", "Paywall"],
  ["recovery", "Recovery offer", true],
].map(([name, label, branch]) => ({
  attribute: `bible_widget_${name}_screen_seen`,
  label: String(label),
  ...(name === "paywall" ? { paywall: true } : {}),
  ...(branch ? { branch: true } : {}),
}));

const VERSY_WIDGET_LEARN_STEPS = [
  ...VERSY_WIDGET_STEPS.filter(({ attribute }) => attribute === "bible_widget_entry_screen_seen"),
  ...[
    ["bibleReadingExperience", "Bible reading experience"],
    ["bibleLearningObstacle", "Bible reading obstacle"],
    ["bibleLearningGoal", "First topic"],
    ["bibleStudyFormat", "Preferred study format"],
    ["learnPlan", "Bible learning introduction"],
  ].map(([name, label]) => ({ attribute: `bible_widget_${name}_screen_seen`, label })),
  ...["widget", "notifications", "notificationsDenied", "reviews", "teamNote", "premiumIntro", "animatedBenefits", "trialReminder", "paywall", "recovery"]
    .map((name) => VERSY_WIDGET_STEPS.find(({ attribute }) => attribute === `bible_widget_${name}_screen_seen`)!),
];

const VERSY_VERSO_STEPS = [
  ["welcome", "Welcome"], ["name", "Name"], ["goals", "Spiritual goals"],
  ["reassurance", "Reassurance"], ["favoritesIntro", "Favorites introduction"], ["favorites", "Verse favorites"],
  ["selectedVerse", "Selected verse"], ["reminders", "Reminders"], ["questionsIntro", "Questions introduction"],
  ["age", "Age"], ["closeness", "Closeness to God"], ["tradition", "Christian tradition"],
  ["faithHabit", "Faith practice"], ["challenge", "Spiritual challenge"], ["screenTime", "Screen time"],
  ["screenTimeSummary", "Screen-time summary"], ["bibleFrequency", "Bible reading frequency"], ["topics", "Topics"],
  ["encouragement", "Encouragement"], ["widget", "Widget preview"], ["profile", "Spiritual profile"],
  ["readingTime", "Daily reading goal"], ["journey", "Journey introduction"], ["plan", "Starter plan (historical)"],
  ["commitment", "Commitment (historical)"], ["dayOne", "Day one"], ["reviews", "Reviews"],
  ["teamNote", "Team note (optional)"], ["offer", "Premium introduction"], ["animatedBenefits", "Animated benefits"], ["trialReminder", "Trial reminder"],
  ["paywall", "Paywall"], ["recovery", "Recovery offer"],
].map(([key, label]) => ({ attribute: `verso_${key}_screen_seen`, label,
  ...(key === "paywall" ? { paywall: true } : {}), ...(["plan", "commitment", "teamNote", "animatedBenefits", "recovery"].includes(key) ? { branch: true } : {}),
}));

/** Poky's activeSequence; the animated intro is inserted just before the plan. */
const POKY_STEPS: UserJourneyStep[] = [
  ["welcome", "Welcome"],
  ["poky_intro", "Poky intro"],
  ["poky_setup", "Poky setup"],
  ["taking_medication", "Medication intro"],
  ["medication", "Medication"],
  ["dose", "Dose"],
  ["shot_frequency", "Frequency"],
  ["right_place", "Right place"],
  ["gender", "Gender"],
  ["first_name", "Name"],
  ["height", "Height & weight"],
  ["starting_point", "Starting point"],
  ["goal_weight", "Goal weight"],
  ["weight_left", "Weight result"],
  ["pace", "Pace"],
  ["app_impact", "App impact"],
  ["daily_routine", "Routine"],
  ["brand_education", "Education"],
  ["side_effect", "Side effects"],
  ["motivation", "Motivation"],
  ["customizing_plan", "Creating plan"],
].map(([name, label]) => ({
  attribute: `${name}_screen_seen`, label,
  ...(name === "starting_point" ? { branch: true } : {}),
}));

export function isPokyRetiredJourneyRoute(key: string) {
  return ["control_plan_a", "control_plan_b", "animated_plan_a", "animated_plan_b"].includes(key);
}

function pokyVariant(key: string, label: string, animated: boolean, plan: string, skipLoading = false): UserJourneyVariant {
  return {
    key,
    label,
    steps: [
      ...POKY_STEPS.filter((step) => !skipLoading || step.attribute !== "customizing_plan_screen_seen")
        .flatMap((step) => [step, ...(step.attribute === "motivation_screen_seen" && !key.endsWith("_plan_b")
          ? [{ attribute: "notifications_screen_seen", label: "Notifications", ...(skipLoading ? {} : { branch: true }) }]
          : [])]),
      ...(animated ? [{ attribute: "animated_plan_intro_screen_seen", label: "Plan intro" }] : []),
      { attribute: "custom_plan_screen_seen", label: plan },
      { attribute: "review_support_screen_seen", label: "Reviews" },
      { attribute: "onboarding_paywall_screen_seen", label: "Paywall", paywall: true },
    ],
  };
}

export function userJourneyDefinition(appId: "glow" | "poky" | "versy"): UserJourneyDefinition | null {
  if (appId === "glow") {
    return {
      title: "User journey",
      variantAttribute: "glow_onboarding_journey_variant",
      minimumInstallVersion: GLOW_NO_NOTE_ONBOARDING_INSTALL_VERSION,
      showEmptyVariants: true,
      cohortAttributes: { glow_onboarding_journey_schema: "1", glow_tracking_environment: "production" },
      note: "The current paywall sequence is Trial introduction → Trial reminder → Paywall. New installs use IAM. Saved manifest-audio journeys remain visible. Notification denial and recovery are optional branches.",
      variants: [
        glowVariant("iam", "IAM", GLOW_IAM_STEPS),
        glowVariant("manifest-audio", "manifest-audio", GLOW_MANIFEST_AUDIO_STEPS),
      ],
    };
  }
  if (appId === "versy") {
    return {
      title: "User journey",
      variantAttribute: "versy_onboarding_journey_variant",
      showEmptyVariants: true,
      cohortAttributes: { versy_onboarding_journey_schema: "2", versy_tracking_environment: "production" },
      note: `New iOS installs use this split in every country: ${VERSY_VERSO_ALLOCATION}. The team-note experiment runs on Verso, Full, and Shorter. Historical Full Learn and Scroll paths remain available.`,
      variants: [
        { key: "bible_widget", label: "Full", family: "Bible Widget", steps: VERSY_WIDGET_STEPS },
        { key: VERSY_VERSO_VARIANT, label: "Verso", steps: VERSY_VERSO_STEPS },
        { key: "bible_widget_shorter", label: "Shorter", family: "Bible Widget", steps: VERSY_WIDGET_STEPS.filter(
          (step) => !["bible_widget_relationshipWithGod_screen_seen", "bible_widget_habit_screen_seen"].includes(step.attribute),
        ) },
        { key: VERSY_WIDGET_LEARN_VARIANT, label: "Full · Learn", family: "Bible Widget", steps: VERSY_WIDGET_LEARN_STEPS },
        { key: "scroll_the_bible", label: "Bible Scroll", family: "Bible Scroll", steps: [
          ["welcome", "Welcome"], ["scrollingHours", "Scrolling hook"], ["fedYourSoul", "Verse swipe preview"],
          ["closeness", "Closeness to God"], ["familiarity", "Bible familiarity"],
          ["goal", "Learning goal"], ["obstacle", "Reading obstacle"],
          ["reassurance", "The Bible can make sense"], ["verseStory", "Verse explanation"],
          ["readingHabit", "Reading habit"], ["notifications", "Daily reminders"], ["reviews", "Reviews"],
          ["teamNote", "Team note (optional)"], ["goDeeper", "Premium preview"], ["benefits", "Benefits"], ["remindPromise", "Trial reminder"], ["trial", "Trial paywall"],
        ].map(([name, label]) => ({ attribute: `scroll_bible_${name}_screen_seen`, label,
          ...(["benefits", "teamNote"].includes(name) ? { branch: true } : {}),
          ...(name === "trial" ? { paywall: true } : {}) })) },
        ...[
          { key: "scroll_the_bible_animations", label: "Animations" },
          { key: "scroll_the_bible_videos", label: "Videos" },
        ].map(({ key, label }) => ({ key, label, family: "Bible Scroll", steps: [
          ["welcome", "Welcome"], ["scrollingHours", "Scrolling hook"], ["feed", "Verse scrolling"],
          ["reading", "Books and chapters"], ["explanation", "Verse explanations"], ["search", "Search and deeper study"],
          ["reviews", "Reviews"], ["teamNote", "Team note (optional)"], ["goDeeper", "Premium preview"],
          ["benefits", "Benefits"], ["remindPromise", "Trial reminder"], ["trial", "Trial paywall"],
        ].map(([name, label]) => ({ attribute: `scroll_bible_${name}_screen_seen`, label,
          ...(["teamNote", "remindPromise"].includes(name) ? { branch: true } : {}),
          ...(name === "trial" ? { paywall: true } : {}) })) })),
      ].map((variant) => ({ ...variant, steps: variant.steps.map((step) => ({
        ...step, attribute: `versy_journey_${step.attribute}`,
        ...(step.attribute === "bible_widget_reviews_screen_seen" && variant.key !== VERSY_WIDGET_LEARN_VARIANT ? { branch: true } : {}),
      })) })),
    };
  }
  if (appId === "poky") {
    return {
      title: "User journey",
      variantAttribute: "onboarding_variant",
      showEmptyVariants: true,
      cohortAttributes: {
        poky_onboarding_journey_schema: "1",
        poky_tracking_environment: "production",
      },
      note: "Plan B v2 is the current design in both 50/50 intro routes and skips Creating plan. Hatched Plan A and original Plan B routes show historical results. Paywall seen includes native, trial and Superwall onboarding paywalls.",
      variants: [
        pokyVariant("control_plan_a", "No intro · Plan A", false, "Plan A"),
        pokyVariant("control_plan_b", "No intro · Plan B", false, "Plan B"),
        pokyVariant("animated_plan_a", "Animated intro · Plan A", true, "Plan A"),
        pokyVariant("animated_plan_b", "Animated intro · Plan B", true, "Plan B"),
        pokyVariant("control_plan_b_v2", "No intro · Plan B v2", false, "Plan B v2", true),
        pokyVariant("animated_plan_b_v2", "Animated intro · Plan B v2", true, "Plan B v2", true),
      ],
    };
  }
  return null;
}

export function unsupportedUserJourney(appId: "glow" | "poky" | "versy"): UserJourneyReport {
  return {
    status: "unsupported",
    title: "User journey",
    variants: [],
    note: `${appId === "poky" ? "Poky" : "This app"} has no screen-by-screen Superwall journey.`,
  };
}

export function buildUserJourney(
  definition: UserJourneyDefinition,
  rows: { variant: string; key: string; users: number }[],
): UserJourneyReport {
  const assigned = new Map<string, number>();
  const seen = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (row.key === ASSIGNED_KEY) {
      assigned.set(row.variant, row.users);
      continue;
    }
    const counts = seen.get(row.variant) ?? new Map<string, number>();
    counts.set(row.key, row.users);
    seen.set(row.variant, counts);
  }

  const variants = definition.variants.flatMap((variant) => {
    const cohort = assigned.get(variant.key) ?? 0;
    if (cohort <= 0 && !definition.showEmptyVariants) return [];
    const counts = seen.get(variant.key) ?? new Map<string, number>();
    const steps = variant.steps.map((step) => {
      const users = counts.get(step.attribute) ?? 0;
      return { ...step, users, share: cohort > 0 ? users / cohort : 0 };
    });
    const completion = steps.find((step) => step.completion) ?? [...steps].reverse().find((step) => step.paywall);
    return [{
      key: variant.key,
      label: variant.label,
      ...(variant.family ? { family: variant.family } : {}),
      assigned: cohort,
      completionShare: completion?.share ?? 0,
      recorded: steps.some((step) => step.users > 0),
      steps,
    }];
  });

  if (variants.length === 0) {
    return { status: "empty", title: definition.title, variants: [], note: `No assigned installs in this window.${definition.note ? ` ${definition.note}` : ""}` };
  }
  return {
    status: variants.some((variant) => variant.assigned > 0) ? "ready" : "empty",
    title: definition.title,
    variants,
    ...(definition.note
      ? { note: definition.note }
      : definition.minimumInstallVersion
      ? { note: `Includes installs on version ${definition.minimumInstallVersion} or later, when screen progress tracking became available.` }
      : {}),
  };
}

/** Lost users versus the previous main-path screen. Branches do not move that baseline. */
export function journeyDrops(steps: UserJourneyStepResult[], assigned: number): UserJourneyDrop[] {
  let baseline = assigned;
  return steps.map((step) => {
    const lost = Math.max(0, baseline - step.users);
    const drop = {
      attribute: step.attribute,
      lost,
      lostShare: baseline > 0 ? lost / baseline : 0,
      branch: Boolean(step.branch),
    };
    if (!step.branch) baseline = step.users;
    return drop;
  });
}

export function largestDropAttributes(drops: UserJourneyDrop[], count = 3) {
  return drops
    .filter((drop) => !drop.branch && drop.lost > 0)
    .sort((a, b) => b.lost - a.lost)
    .slice(0, count)
    .map((drop) => drop.attribute);
}

export { ASSIGNED_KEY };

/** Numeric release ordering; unknown first-seen versions never become a later version. */
export function journeyVersion(value: string): string {
  return versionParts(value.trim()) ? value.trim() : "unknown";
}

export function withJourneyInstallVersions(
  report: UserJourneyReport | null,
  installs: { appVersion: string }[],
): UserJourneyReport | null {
  if (!report || report.status === "unavailable" || report.status === "unsupported") return report;
  const counts = new Map<string, number>();
  for (const install of installs) {
    const version = journeyVersion(install.appVersion);
    counts.set(version, (counts.get(version) ?? 0) + 1);
  }
  const versions = new Map((report.versions ?? []).map((entry) => [entry.version, entry]));
  for (const [version, count] of counts) {
    const existing = versions.get(version);
    versions.set(version, { version, installs: count, tracked: existing?.tracked ?? 0, variants: existing?.variants ?? [] });
  }
  return { ...report, versions: [...versions.values()].sort((a, b) => {
    if (a.version === "unknown") return 1;
    if (b.version === "unknown") return -1;
    const left = versionParts(a.version)!;
    const right = versionParts(b.version)!;
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const difference = (right[i] ?? 0) - (left[i] ?? 0);
      if (difference) return difference;
    }
    return a.version.localeCompare(b.version);
  }) };
}
