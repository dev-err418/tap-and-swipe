import { observedSessionDays } from "./experiment-session-rate";
import { observedExperimentRun, type ExperimentRun } from "./experiment-run";

export const VERSY_RELEASE_VERSION = "1.4.0";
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
    id: "versy_paywall_access_140_v1",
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
] as const;

export const RELEASE_EXPERIMENT_DAY = 86_400_000;
export const RELEASE_EXPERIMENT_HORIZON = 30;

export type ReleaseExposure = {
  user: string;
  experiment: string;
  variant: string;
  enrolledAt: number;
  sessions: number;
};

export type ReleaseTransaction = {
  appUserId: string | null;
  originalTransactionId: string;
  transactionId: string;
  at: number;
  revision: number;
  refund: boolean;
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
};

export type VersyReleaseReport = {
  status: "ready" | "empty" | "setup_required" | "unavailable";
  asOf: number;
  experiments: {
    id: typeof VERSY_RELEASE_EXPERIMENTS[number]["id"];
    title: string;
    rows: {
      id: string;
      label: string;
      allocation: number;
      run?: ExperimentRun;
      users: number;
      sessions: number;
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
): VersyReleaseReport {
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

    const metrics = new Map<string, ReleaseUserMetrics>();
    for (const [user, exposure] of users) {
      metrics.set(user, {
        sessions: exposure.sessions,
        days: observedSessionDays(exposure.enrolledAt, exposure.enrolledAt, endAt(exposure, asOf)),
        trial: false, paid: false, refunded: false, proceeds: 0, proceedsD8: 0,
        matureD8: exposure.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY <= asOf, incompleteMoney: false,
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
        users: members.length, sessions, sessionsPerUserDay: days > 0 ? sessions / days : null,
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
        arpuD8: moneyAvailable && mature.length > 0
          ? mature.reduce((sum, member) => sum + member.proceedsD8, 0) / mature.length : null,
      };
    });
    return { id, title, rows, excludedConflicts: conflicts.size };
  });
  return { status: experiments.some(({ rows }) => rows.some(({ users }) => users > 0)) ? "ready" : "empty", asOf, experiments };
}

function endAt(exposure: ReleaseExposure, asOf: number) {
  return Math.min(asOf, exposure.enrolledAt + RELEASE_EXPERIMENT_HORIZON * RELEASE_EXPERIMENT_DAY);
}

function applyMoney(
  transactions: ReleaseTransaction[],
  users: Map<string, ReleaseExposure>,
  metrics: Map<string, ReleaseUserMetrics>,
  asOf: number,
) {
  const charges = new Map<string, ReleaseTransaction>();
  const refunds = new Map<string, ReleaseTransaction>();
  for (const tx of transactions) {
    const key = tx.originalTransactionId && tx.transactionId ? `${tx.originalTransactionId}:${tx.transactionId}` : null;
    const owner = tx.appUserId ? users.get(tx.appUserId) : undefined;
    if (!key || !Number.isFinite(tx.at) || !Number.isFinite(tx.revision)) {
      if (owner && owner.enrolledAt <= tx.at && tx.at < endAt(owner, asOf)) metrics.get(owner.user)!.incompleteMoney = true;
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
    const amount = charge.proceeds;
    if (charge.trial) user.trial = true;
    if (amount === null || !Number.isFinite(amount)) {
      if (!charge.trial) user.incompleteMoney = true;
      continue;
    }
    user.proceeds += amount;
    if (charge.at < exposure.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY) user.proceedsD8 += amount;
    if (amount <= 0) continue;
    user.paid = true;

    const refund = refunds.get(key);
    if (!refund || refund.at < charge.at || refund.at >= endAt(exposure, asOf)) continue;
    user.refunded = true;
    if (refund.proceeds === null || !Number.isFinite(refund.proceeds)) {
      user.incompleteMoney = true;
      continue;
    }
    const reversal = Math.abs(refund.proceeds);
    user.proceeds -= reversal;
    if (refund.at < exposure.enrolledAt + 8 * RELEASE_EXPERIMENT_DAY) user.proceedsD8 -= reversal;
  }
}
