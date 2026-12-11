import { observedSessionDays } from "./experiment-session-rate";
import { parsePaywallAttributes, type PaywallAttribute } from "./native-paywall-analytics";
import { observedExperimentRun, type ExperimentRun } from "./experiment-run";

export const VERSY_PAYWALL_ACCESS_EXPERIMENT = "versy_paywall_access_140_v1";
export const VERSY_PAYWALL_PRESENTATION_EXPERIMENT = "versy_paywall_presentation_v1";
export const VERSY_PAYWALL_REMINDER_EXPERIMENT = "versy_paywall_reminder_v1";
export const VERSY_RELEASE_EXPERIMENTS = [
  {
    id: "versy_bottom_tabs_v1",
    title: "Bottom tabs vs Control",
    variants: [
      { id: "bottom_tabs", label: "Bottom tabs", allocation: 70 },
      { id: "control", label: "Control", allocation: 30 },
    ],
  },
  {
    id: VERSY_PAYWALL_ACCESS_EXPERIMENT,
    title: "Soft vs Hard paywall",
    variants: [
      { id: "soft", label: "Soft paywall", allocation: 50 },
      { id: "hard", label: "Hard paywall", allocation: 50 },
    ],
  },
  {
    id: "versy_paywall_weekly_monthly_v1",
    title: "Weekly vs Monthly",
    variants: [
      { id: "weekly", label: "Weekly · no trial", allocation: 50 },
      { id: "monthly", label: "Monthly · no trial", allocation: 50 },
    ],
  },
  {
    id: VERSY_PAYWALL_PRESENTATION_EXPERIMENT,
    title: "Onboarding paywall flows",
    variants: [
      { id: "timeline", label: "Timeline", allocation: 25 },
      { id: "centered_offer", label: "Centered offer", allocation: 25 },
      { id: "subscriber_headline", label: "87% subscriber headline", allocation: 25 },
      { id: "animated_scroll", label: "Animated Bible Scroll", allocation: 25 },
    ],
  },
  {
    id: VERSY_PAYWALL_REMINDER_EXPERIMENT,
    title: "Trial reminder timing",
    variants: [
      { id: "fixed_timing", label: "Fixed reminder", allocation: 50 },
      { id: "choose_timing", label: "Choose when to be reminded", allocation: 50 },
    ],
  },
] as const;

export const RELEASE_EXPERIMENT_DAY = 86_400_000;
export const RELEASE_EXPERIMENT_HORIZON = 30;

export type ReleaseExposure = {
  user: string;
  experiment: string;
  variant: string;
  enrolledAt: number;
  sessions: number;
  sessionsFrom?: number | null;
};

export type ReleaseTransaction = {
  appUserId: string | null;
  originalTransactionId: string;
  transactionId: string;
  at: number;
  purchasedAt?: number;
  revision: number;
  refund: boolean;
  name?: string;
  trial: boolean;
  proceeds: number | null;
};

type ReleaseUserMetrics = {
  sessions: number;
  days: number;
  trial: boolean;
  paid: boolean;
  refunded: boolean;
  proceeds: number;
  proceedsD8: number;
  matureD8: boolean;
  incompleteMoney: boolean;
  incompleteD8Money: boolean;
};

export type SoftPaywallUpgrades = {
  status: "ready" | "empty" | "unavailable";
  rows: { placement: string; label: string; surface: "Onboarding" | "In-app" | "Unknown"; starts: number; trials: number; paid: number }[];
};

export type VersyReleaseReport = {
  status: "ready" | "empty" | "setup_required" | "unavailable";
  asOf: number;
  softPaywallUpgrades: SoftPaywallUpgrades;
  experiments: {
    id: typeof VERSY_RELEASE_EXPERIMENTS[number]["id"];
    title: string;
    rows: {
      id: string;
      label: string;
      allocation: number;
      run?: ExperimentRun;
      users: number;
      sessions: number | null;
      sessionsPerUserDay: number | null;
      trials: number | null;
      paid: number | null;
      paidRate: number | null;
      refundedUsers: number | null;
      refundRate: number | null;
      proceeds: number | null;
      proceedsVariance: number | null;
      arpu: number | null;
      matureD8Users: number;
      arpuD8: number | null;
    }[];
    excludedConflicts: number;
  }[];
};

export function buildVersyReleaseReport(
  exposures: ReleaseExposure[],
  transactions: ReleaseTransaction[] | null,
  asOf: number,
  purchaseAttributes: PaywallAttribute[] | null = null,
): VersyReleaseReport {
  let softPaywallUpgrades: SoftPaywallUpgrades = { status: "unavailable", rows: [] };
  const experiments = VERSY_RELEASE_EXPERIMENTS.map(({ id, title, variants }) => {
    const users = new Map<string, ReleaseExposure>();
    const conflicts = new Set<string>();
    for (const exposure of exposures) {
      if (exposure.experiment !== id || !variants.some((variant) => variant.id === exposure.variant)) continue;
      if (!exposure.user || !Number.isSafeInteger(exposure.enrolledAt) || exposure.enrolledAt <= 0
        || exposure.enrolledAt >= asOf || !Number.isSafeInteger(exposure.sessions) || exposure.sessions < 0) continue;
      const previous = users.get(exposure.user);
      if (previous && (previous.variant !== exposure.variant || previous.enrolledAt !== exposure.enrolledAt)) {
        conflicts.add(exposure.user);
      } else if (!previous || previous.sessions < exposure.sessions) {
        users.set(exposure.user, exposure);
      }
    }
    for (const user of conflicts) users.delete(user);

    if (id === VERSY_PAYWALL_ACCESS_EXPERIMENT && transactions && purchaseAttributes) {
      softPaywallUpgrades = summarizeSoftPaywallUpgrades(users, transactions, purchaseAttributes, asOf);
    }

    const metrics = new Map<string, ReleaseUserMetrics>();
    for (const [user, exposure] of users) {
      const sessionStart = exposure.sessionsFrom === undefined ? exposure.enrolledAt : exposure.sessionsFrom;
      metrics.set(user, {
        sessions: exposure.sessions,
        days: sessionStart === null ? 0 : observedSessionDays(sessionStart, sessionStart, endAt(exposure, asOf)),
        trial: false, paid: false, refunded: false, proceeds: 0, proceedsD8: 0,
        matureD8: exposure.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY <= asOf, incompleteMoney: false, incompleteD8Money: false,
      });
    }
    if (transactions) applyMoney(transactions, users, metrics, asOf);

    const rows = variants.map((variant) => {
      const cohort = [...users.values()].filter((exposure) => exposure.variant === variant.id);
      const members = cohort.map(({ user }) => metrics.get(user)!);
      const sessions = members.reduce((sum, member) => sum + member.sessions, 0);
      const days = members.reduce((sum, member) => sum + member.days, 0);
      const moneyAvailable = transactions !== null && members.length > 0 && !members.some((member) => member.incompleteMoney);
      const paid = members.filter((member) => member.paid).length;
      const refunds = members.filter((member) => member.refunded).length;
      const proceeds = members.reduce((sum, member) => sum + member.proceeds, 0);
      const meanProceeds = moneyAvailable ? proceeds / members.length : null;
      const mature = members.filter((member) => member.matureD8);
      return {
        ...variant, run: observedExperimentRun(cohort.map(({ enrolledAt }) => enrolledAt), asOf),
        users: members.length, sessions: days > 0 ? sessions : null, sessionsPerUserDay: days > 0 ? sessions / days : null,
        trials: moneyAvailable ? members.filter((member) => member.trial).length : null,
        paid: moneyAvailable ? paid : null,
        paidRate: moneyAvailable ? paid / members.length : null,
        refundedUsers: moneyAvailable ? refunds : null,
        refundRate: moneyAvailable && paid > 0 ? refunds / paid : null,
        proceeds: moneyAvailable ? proceeds : null,
        proceedsVariance: meanProceeds != null && members.length > 1
          ? members.reduce((sum, member) => sum + (member.proceeds - meanProceeds) ** 2, 0) / (members.length - 1) : null,
        arpu: meanProceeds,
        matureD8Users: mature.length,
        arpuD8: transactions !== null && mature.length > 0 && !mature.some((member) => member.incompleteD8Money)
          ? mature.reduce((sum, member) => sum + member.proceedsD8, 0) / mature.length : null,
      };
    });
    return { id, title, rows, excludedConflicts: conflicts.size };
  });
  return { status: experiments.some(({ rows }) => rows.some(({ users }) => users > 0)) ? "ready" : "empty", asOf, softPaywallUpgrades, experiments };
}

function endAt(exposure: { enrolledAt: number }, asOf: number) {
  return Math.min(asOf, exposure.enrolledAt + RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY);
}

const placementLabels: Record<string, string> = {
  reading_plans_upgrade: "Reading Plans",
  christmas_reading_upgrade: "Christmas Reading",
  themes_upgrade: "Themes",
  verse_study_upgrade: "Explain Verse",
  icons_upgrade: "App Icons",
  settings_upgrade: "Profile / Settings",
  home_crown: "Home Crown",
  categories_upgrade: "Categories",
  categories_upgrade_top_card: "Categories Top Card",
  own_affirmations_upgrade: "Custom Affirmations",
  prayer_upgrade: "Prayer",
  daily_gift_app_open: "Daily Gift",
  onboarding_recovery: "Onboarding Recovery",
  onboarding_bible_widget: "Bible Widget · Full",
  onboarding_bible_widget_learn: "Bible Widget · Learn",
  onboarding_bible_widget_shorter: "Bible Widget · Shorter",
  onboarding_verso: "Verso",
  onboarding_scroll_bible: "Bible Scroll",
  onboarding_scroll_bible_animations: "Bible Scroll · Animations",
  onboarding_scroll_bible_videos: "Bible Scroll · Videos",
  onboarding_short_prayer: "Onboarding paywall",
  onboarding_short_prayer_no_trial: "Onboarding paywall · No trial",
  winback_offer: "Win-back offer",
  unknown: "Unattributed",
};

function summarizeSoftPaywallUpgrades(
  exposures: Map<string, ReleaseExposure>,
  transactions: ReleaseTransaction[],
  attributes: PaywallAttribute[],
  asOf: number,
): SoftPaywallUpgrades {
  const charges = new Map<string, ReleaseTransaction>();
  for (const tx of transactions) {
    const exposure = tx.appUserId ? exposures.get(tx.appUserId) : undefined;
    if (exposure?.variant !== "soft" || tx.refund || !tx.originalTransactionId || !tx.transactionId
      || !Number.isFinite(tx.at) || !Number.isFinite(tx.revision)
      || tx.at < exposure.enrolledAt || tx.at >= endAt(exposure, asOf)) continue;
    const key = `${tx.appUserId}:${tx.originalTransactionId}:${tx.transactionId}`;
    const previous = charges.get(key);
    if (!previous || previous.revision < tx.revision) charges.set(key, tx);
  }

  const starts = new Map<string, ReleaseTransaction>();
  const paidChains = new Map<string, number>();
  for (const tx of charges.values()) {
    const user = tx.appUserId!;
    if (tx.proceeds != null && Number.isFinite(tx.proceeds) && tx.proceeds > 0) {
      const key = `${user}:${tx.originalTransactionId}`;
      paidChains.set(key, Math.max(paidChains.get(key) ?? 0, tx.at));
    }
    const previous = starts.get(user);
    if (tx.name === "initial_purchase" && (!previous || tx.at < previous.at
      || (tx.at === previous.at && tx.transactionId < previous.transactionId))) starts.set(user, tx);
  }

  const { purchases } = parsePaywallAttributes(attributes);
  const origins = new Map(purchases.map(({ owner, purchase }) =>
    [`${owner}:${purchase.originalTransactionID}:${purchase.transactionID}`, purchase.context]));
  const rows = new Map<string, SoftPaywallUpgrades["rows"][number]>();
  for (const placement of ["reading_plans_upgrade", "christmas_reading_upgrade", "themes_upgrade", "verse_study_upgrade", "icons_upgrade"]) {
    rows.set(placement, { placement, label: placementLabels[placement], surface: "In-app", starts: 0, trials: 0, paid: 0 });
  }
  for (const [user, tx] of starts) {
    const chain = `${user}:${tx.originalTransactionId}`;
    const context = origins.get(`${chain}:${tx.transactionId}`);
    const origin = context?.placement ?? "unknown";
    // The native ledger shares one widget paywall ID across Full and Learn.
    const placement = origin === "onboarding_bible_widget" && context?.variant === "bible_widget_learn"
      ? "onboarding_bible_widget_learn" : origin;
    const row = rows.get(placement) ?? {
      placement,
      label: placementLabels[placement] ?? placement.replaceAll("_", " "),
      surface: placement === "unknown" ? "Unknown" : placement.startsWith("onboarding_") ? "Onboarding" : "In-app",
      starts: 0, trials: 0, paid: 0,
    } satisfies SoftPaywallUpgrades["rows"][number];
    row.starts++;
    if (tx.trial) row.trials++;
    if ((paidChains.get(chain) ?? 0) >= tx.at) row.paid++;
    rows.set(placement, row);
  }
  return {
    status: starts.size ? "ready" : "empty",
    rows: [...rows.values()].sort((a, b) => b.starts - a.starts),
  };
}

export function releaseDay8Proceeds(exposures: { user: string; enrolledAt: number }[], transactions: ReleaseTransaction[] | null, asOf: number) {
  const mature = exposures.filter(({ enrolledAt }) => enrolledAt + 8 * RELEASE_EXPERIMENT_DAY <= asOf);
  if (!transactions || !mature.length) return { users: mature.length, proceeds: transactions ? 0 : null };
  const metrics = new Map<string, ReleaseUserMetrics>(mature.map(({ user }) => [user, {
    sessions: 0, days: 0, trial: false, paid: false, refunded: false, proceeds: 0, proceedsD8: 0,
    matureD8: true, incompleteMoney: false, incompleteD8Money: false,
  }]));
  applyMoney(transactions, new Map(mature.map((row) => [row.user, row])), metrics, asOf);
  const values = [...metrics.values()];
  return { users: mature.length, proceeds: values.some((row) => row.incompleteD8Money)
    ? null : values.reduce((sum, row) => sum + row.proceedsD8, 0) };
}

function applyMoney(
  transactions: ReleaseTransaction[],
  users: Map<string, { user: string; enrolledAt: number }>,
  metrics: Map<string, ReleaseUserMetrics>,
  asOf: number,
) {
  const charges = new Map<string, ReleaseTransaction>();
  const refunds = new Map<string, ReleaseTransaction>();
  for (const tx of transactions) {
    const key = tx.originalTransactionId && tx.transactionId ? `${tx.originalTransactionId}:${tx.transactionId}` : null;
    const owner = tx.appUserId ? users.get(tx.appUserId) : undefined;
    if (!key || !Number.isFinite(tx.at) || !Number.isFinite(tx.revision)) {
      if (owner && owner.enrolledAt <= tx.at && tx.at < endAt(owner, asOf)) {
        const user = metrics.get(owner.user)!;
        user.incompleteMoney = true;
        if (tx.at <= owner.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY) user.incompleteD8Money = true;
      }
      continue;
    }
    const collection = tx.refund ? refunds : charges;
    const previous = collection.get(key);
    if (!previous || previous.revision < tx.revision) collection.set(key, tx);
  }

  for (const [key, charge] of charges) {
    const exposure = charge.appUserId ? users.get(charge.appUserId) : undefined;
    if (!exposure || charge.at < exposure.enrolledAt || charge.at >= endAt(exposure, asOf)) continue;
    const user = metrics.get(exposure.user)!;
    const day8End = exposure.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY;
    const purchasedAt = charge.purchasedAt != null && Number.isFinite(charge.purchasedAt) && charge.purchasedAt > 0
      ? charge.purchasedAt : charge.at;
    const withinDay8 = purchasedAt >= exposure.enrolledAt && purchasedAt <= day8End;
    const amount = charge.proceeds;
    if (charge.trial) user.trial = true;
    if (amount === null || !Number.isFinite(amount)) {
      if (!charge.trial) {
        user.incompleteMoney = true;
        if (withinDay8) user.incompleteD8Money = true;
      }
      continue;
    }
    user.proceeds += amount;
    if (withinDay8) user.proceedsD8 += amount;
    if (amount <= 0) continue;
    user.paid = true;

    const refund = refunds.get(key);
    if (!refund || refund.at < charge.at || refund.at >= endAt(exposure, asOf)) continue;
    user.refunded = true;
    if (refund.proceeds === null || !Number.isFinite(refund.proceeds)) {
      user.incompleteMoney = true;
      if (withinDay8 && refund.at <= day8End) user.incompleteD8Money = true;
      continue;
    }
    const reversal = Math.abs(refund.proceeds);
    user.proceeds -= reversal;
    if (withinDay8 && refund.at <= day8End) user.proceedsD8 -= reversal;
  }
}
