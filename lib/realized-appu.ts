import { isMobileMoneyEvent } from "./mobile-app-money";
import { isPokyOfferAssignment } from "./poky-onboarding-offer";
import { VERSY_PRICE_TEST_START, VERSY_REUSED_YEARLY_PRODUCT } from "./versy-paywall-policy";

const DAY = 86_400_000;
const GLOW_YEARLY_PRODUCTS: Record<string, string> = {
  yr_34: "com.arthurbuildsstuff.glow.yearly.3499",
  yr_49: "com.arthurbuildsstuff.glow.Annual",
  yr_59: "com.arthurbuildsstuff.glow.pro.yearly",
};
export type RealizedAppu = { users: number; proceeds: number; missingMoney: boolean };
export type WithRealizedAppu = { realizedAppu?: RealizedAppu };
type Member = { appUserId: string; startedAt: number; trialDays: number };
type Event = {
  appUserId: string; originalTransactionId: string; transactionId?: string;
  name: string; periodType?: string; isRefund?: boolean;
  eventTs: number; attributionTs?: number; expiresAt?: number; netProceeds: number | null;
};

export const emptyRealizedAppu = (): RealizedAppu => ({ users: 0, proceeds: 0, missingMoney: false });
export function mergeRealizedAppu(target: WithRealizedAppu, source: WithRealizedAppu) {
  if (!source.realizedAppu) return;
  const total = target.realizedAppu ??= emptyRealizedAppu();
  total.users += source.realizedAppu.users;
  total.proceeds += source.realizedAppu.proceeds;
  total.missingMoney ||= source.realizedAppu.missingMoney;
}
export function realizedAppuValue(metric: RealizedAppu | undefined): number | null {
  return metric && metric.users > 0 && !metric.missingMoney ? metric.proceeds / metric.users : null;
}
export function realizedAppuSuffix(metric: RealizedAppu | undefined): string {
  if (!metric) return "";
  const value = realizedAppuValue(metric);
  return ` (${value == null ? "—" : value.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 })} realized)`;
}

export function versyProductTrialDays(product?: string, offeredAt?: number): number {
  // This SKU switched to a seven-day trial without changing its ID.
  if (product === VERSY_REUSED_YEARLY_PRODUCT) {
    return offeredAt !== undefined && offeredAt < VERSY_PRICE_TEST_START ? 3 : 7;
  }
  if (product?.endsWith(".trial3")) return 3;
  if (product === "com.arthurbuildsstuff.bible.YearlyDiscount" || product === "com.arthurbuildsstuff.bible.Weekly") return 0;
  // Historical/unknown standard offers use the full seven-day observation window.
  return 7;
}

/** Prefer the immutable offer at enrollment; an upgrade must not shorten its history. */
export function versyMember(install: { appUserId: string; installedAt: number },
  attributes?: Record<string, string>, outcomeStart = install.installedAt): Member {
  const startedAt = Math.max(install.installedAt, outcomeStart);
  let product: string | undefined;
  let offeredAt = startedAt;
  const currentAssignedAt = Number(attributes?.yearly_price_assigned_at);
  if (Number.isFinite(currentAssignedAt) && currentAssignedAt > 0 && currentAssignedAt === outcomeStart) {
    product = attributes?.yearly_price_product_id;
    offeredAt = currentAssignedAt;
  } else {
    for (const key of ["gp1_a_versy_onboarding_outcomes_v1", "gp1_a_versy_onboarding_outcomes_v3"]) {
      try {
        let record = JSON.parse(attributes?.[key] ?? "null");
        if (typeof record === "string") record = JSON.parse(record);
        if (record?.schema !== 1 || record.environment !== "production" || typeof record.expectedProduct !== "string") continue;
        product = record.expectedProduct;
        if (Number.isFinite(record.assignedAt) && record.assignedAt > 0) offeredAt = record.assignedAt;
        break;
      } catch { /* Unknown original offers retain the conservative seven-day window. */ }
    }
  }
  return { appUserId: install.appUserId, startedAt, trialDays: versyProductTrialDays(product, offeredAt) };
}

/** Offered observation window, including non-payers; purchases never select the cohort. */
export function productTrialDays(product?: string, offeredAt?: number): number {
  if (product === "arthurbuildsstuff.peptides.yearly.trial") return 3;
  if (product === "arthurbuildsstuff.peptides.yearly.trial7") return 7;
  if (["arthurbuildsstuff.peptides.yearly", "arthurbuildsstuff.peptides.yearly.5999",
    "arthurbuildsstuff.peptides.weekly.899", "arthurbuildsstuff.peptides.yearly.recovery.2499",
    "com.arthurbuildsstuff.glow.Weekly"].includes(product ?? "")) return 0;
  return versyProductTrialDays(product, offeredAt);
}

/** Match each app's saved assignment; unknown offers keep the full seven-day window. */
export function realizedAppuMember(install: { appUserId: string; installedAt: number },
  attributes?: Record<string, string>, outcomeStart = install.installedAt, asOf = Date.now()): Member {
  const startedAt = Math.max(install.installedAt, outcomeStart);
  if (isPokyOfferAssignment(attributes)) {
    const assignedAt = Number(attributes?.onboarding_offer_assigned_at);
    if (Number.isFinite(assignedAt) && assignedAt > 0 && assignedAt <= asOf) {
      const variant = attributes!.onboarding_offer_variant;
      return { appUserId: install.appUserId, startedAt,
        trialDays: variant === "current" ? 0 : variant === "trial" ? 3 : 7 };
    }
  }
  // Glow retains its original v4 record on upgrade; never replace it with v5.
  for (const experiment of ["native_yearly_prices_v4", "native_yearly_prices_v5"]) {
    const value = attributes?.[`gp1_a_${experiment}`];
    if (value === undefined) continue;
    try {
      let record = JSON.parse(value);
      if (typeof record === "string") record = JSON.parse(record);
      const threeDay = experiment === "native_yearly_prices_v5" && typeof record?.variant === "string" && record.variant.endsWith("_3d");
      const baseProduct = GLOW_YEARLY_PRODUCTS[threeDay ? record.variant.slice(0, -3) : record?.variant];
      if (record?.schema === 1 && record.environment === "production" && record.experiment === experiment
        && Number.isFinite(record.assignedAt) && record.assignedAt > 0 && record.assignedAt <= asOf
        && record.randomized === true && record.variantCount === (experiment === "native_yearly_prices_v4" ? 3 : 6)
        && record.variant === record.paywall && baseProduct && record.expectedProduct === `${baseProduct}${threeDay ? ".trial3" : ""}`) {
        return { appUserId: install.appUserId, startedAt, trialDays: productTrialDays(record.expectedProduct) };
      }
    } catch { /* Invalid saved assignments cannot shorten the observation window. */ }
    return { appUserId: install.appUserId, startedAt, trialDays: 7 };
  }
  return versyMember(install, attributes, outcomeStart);
}

/** Mature users include non-payers and cancelled trials. A paid charge never qualifies a user early. */
export function realizedAppuByUser(members: Member[], events: Event[], asOf: number): Map<string, RealizedAppu> {
  const selected = new Map(members.filter((m) => m.appUserId && Number.isFinite(m.startedAt) && m.startedAt <= asOf)
    .map((m) => [m.appUserId, m]));
  const observed = events.filter((e) => Number.isFinite(e.eventTs) && e.eventTs <= asOf);
  const owners = new Map<string, { user: string; at: number }>();
  for (const e of observed) {
    if (e.name !== "initial_purchase" || e.isRefund || !e.originalTransactionId || !e.appUserId) continue;
    const previous = owners.get(e.originalTransactionId);
    if (!previous || e.eventTs < previous.at) owners.set(e.originalTransactionId, { user: e.appUserId, at: e.eventTs });
  }
  const eligibleAt = new Map([...selected].map(([user, m]) => [user, m.startedAt + m.trialDays * DAY]));
  const trials = new Map<string, { event: Event; user: string }>();
  const money = new Map<string, { event: Event; user: string }>();
  for (const event of observed) {
    const owner = owners.get(event.originalTransactionId);
    const user = owner?.user ?? event.appUserId;
    const member = selected.get(user);
    if (!member || event.eventTs < member.startedAt || (owner && owner.at < member.startedAt)) continue;
    if (event.name === "initial_purchase" && event.periodType === "trial" && !event.isRefund) {
      const key = event.originalTransactionId || user;
      const previous = trials.get(key)?.event;
      if (!previous || event.eventTs < previous.eventTs || (event.eventTs === previous.eventTs
        && (event.attributionTs ?? 0) > (previous.attributionTs ?? 0))) trials.set(key, { event, user });
    }
    if (!isMobileMoneyEvent(event) && !event.isRefund) continue;
    const key = `${event.originalTransactionId || user}|${event.transactionId || event.eventTs}|${event.isRefund ? "refund" : "charge"}`;
    const previous = money.get(key)?.event;
    if (!previous || (event.attributionTs ?? 0) > (previous.attributionTs ?? 0)) money.set(key, { event, user });
  }
  for (const { event, user } of trials.values()) {
    const end = event.expiresAt;
    // Missing expiry is unknown maturity, not a zero-day trial. Cancellation and
    // Apple's early renewal delivery do not move the scheduled end forward.
    eligibleAt.set(user, Number.isFinite(end) && end! > event.eventTs
      ? Math.max(eligibleAt.get(user)!, end!) : Infinity);
  }
  const result = new Map([...eligibleAt].filter(([, at]) => at <= asOf)
    .map(([user]) => [user, { ...emptyRealizedAppu(), users: 1 }]));
  for (const { event, user } of money.values()) {
    const row = result.get(user);
    if (!row) continue;
    if (event.name === "initial_purchase" && event.periodType === "trial" && !event.isRefund) continue;
    if (event.netProceeds == null || !Number.isFinite(event.netProceeds)) row.missingMoney = true;
    else row.proceeds += event.isRefund ? -Math.abs(event.netProceeds) : event.netProceeds;
  }
  return result;
}
