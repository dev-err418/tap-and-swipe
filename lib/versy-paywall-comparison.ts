import { VERSY_VERSO_EXPERIMENT, VERSY_VERSO_ROUTES, VERSY_META_ONBOARDING_EXPERIMENT, VERSY_ONBOARDING_EXPERIMENT, VERSY_WIDGET_FRANCE_LEARN_EXPERIMENT, VERSY_WIDGET_LEARN_EXPERIMENT, VERSY_WIDGET_LEARN_ROUTES, VERSY_WIDGET_ONBOARDING_EXPERIMENT, VERSY_WIDGET_PREVIOUS_LEARN_EXPERIMENT, VERSY_WIDGET_SCROLL_ONBOARDING_EXPERIMENT } from "./versy-onboarding-routes";
import { buildVersyNoteReport, type VersyNoteReport } from "./versy-paywall-note";
import { experimentInstallCohort, EXPERIMENT_MINIMUM_INSTALL_VERSION } from "./app-experiment-cohort";
import { emptyVersionConversions, versionCohortConversions, versionCohortConversionsWithDay8 } from "./version-cohort-conversions";
import { parsePaywallAttributes } from "./native-paywall-analytics";
import { isMobileMoneyEvent } from "./mobile-app-money";
import type { PaywallCohortComparison } from "./glow-paywall-cohort-comparisons";
import { versyWidgetPaywallAccess } from "./versy-paywall-policy";
import { buildVersyScrollAccessComparison } from "./versy-scroll-paywall-access";
import { androidOnboardingAssignment, VERSY_ANDROID_ROUTES } from "./versy-android-experiments";
import { VERSY_ANDROID_INSTALL_VERSION, type VersyAnalyticsPlatform } from "./versy-analytics-platform";
import { observedExperimentRun } from "./experiment-run";

type Install = Parameters<typeof versionCohortConversions>[0][number] & { country: string };
type Event = Parameters<typeof versionCohortConversions>[1][number];
type Member = { install: Install; start: number; variant: string };
export type VersyPaywallCheckpoint = {
  hours: 24 | 48; installs: number; trials: number; uncancelledTrials: number;
  paid: number; uncancelledOrPaid: number; missingMoney: boolean; missingTrialExpiry: boolean;
};
export type VersyPaywallComparison = PaywallCohortComparison & {
  asOf: number;
  noteExperiment?: VersyNoteReport;
  onboardingExperiments?: (PaywallCohortComparison & { id: string; title: string })[];
  scrollAccess?: ReturnType<typeof buildVersyScrollAccessComparison>;
  checkpoints: Record<string, VersyPaywallCheckpoint[]>;
};
const LABELS = { hard: "Hard Widget", dismissible: "Dismissible Widget", bible_scroll: "Bible Scroll · Current", bible_scroll_animations: "Bible Scroll · Animations", bible_scroll_videos: "Bible Scroll · Videos" };
const ONBOARDING_EXPERIMENT = "versy_onboarding_outcomes_v1";
export const VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE = `gp1_a_${ONBOARDING_EXPERIMENT}`;
const CURRENT_ONBOARDING_OUTCOMES = "versy_onboarding_outcomes_v3";
export const VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE = `gp1_a_${CURRENT_ONBOARDING_OUTCOMES}`;

const activeOnboarding = [
  { id: VERSY_VERSO_EXPERIMENT, title: "Full / Verso / Shorter", routes: VERSY_VERSO_ROUTES },
  { id: VERSY_WIDGET_LEARN_EXPERIMENT, title: "Full / Full Learn / Shorter", routes: VERSY_WIDGET_LEARN_ROUTES },
] as const;

/** All-country onboarding outcomes across trial lengths, including non-payers. */
export function buildVersyPaywallComparison(installs: Install[], events: Event[],
  attributes: Map<string, Record<string, string>>, asOf = Date.now(), platform: VersyAnalyticsPlatform = "ios"): VersyPaywallComparison {
  if (platform === "android") {
    const enrolled = experimentInstallCohort(installs, VERSY_ANDROID_INSTALL_VERSION, asOf).flatMap((install) => {
      const assignment = androidOnboardingAssignment(attributes.get(install.appUserId), asOf);
      return assignment ? [{ install, ...assignment }] : [];
    });
    const rows = Object.keys(VERSY_ANDROID_ROUTES).map((route) => {
      const members = enrolled.filter((assignment) => assignment.route === route);
      const conversions = versionCohortConversionsWithDay8(members.map(({ install }) => ({ ...install, appVersion: "0" })),
        events, attributes, 0, asOf + 1, asOf, new Map(members.map(({ install, assignedAt }) => [install.appUserId, assignedAt]))).get("0")
        ?? emptyVersionConversions();
      return { version: route, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
        run: observedExperimentRun(members.map(({ assignedAt }) => assignedAt), asOf) };
    });
    return { asOf, status: rows.some((row) => row.installs) ? "ready" : "empty", rows, labels: VERSY_ANDROID_ROUTES,
      warnings: [], checkpoints: {}, noteExperiment: buildVersyNoteReport(installs, events, attributes, 0, asOf + 1, asOf, "assignment", true, platform) };
  }
  let invalidTimes = 0;
  let invalidEnrollments = 0;
  const { assignments } = parsePaywallAttributes([...attributes].flatMap(([appUserId, values]) =>
    [VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE, VERSY_CURRENT_ONBOARDING_ASSIGNMENT_ATTRIBUTE].flatMap((key) =>
      values[key] === undefined ? [] : [{ appUserId, key, value: values[key] }])));
  const eligible = experimentInstallCohort(installs, EXPERIMENT_MINIMUM_INSTALL_VERSION.versy, asOf);
  const onboardingExperiments = activeOnboarding.map(({ id, title, routes }) => {
    const enrolled: { install: Install; flow: string; at: number }[] = [];
    for (const install of eligible) {
      const { appUserId } = install;
      const values = attributes.get(appUserId);
      if (values?.versy_tracking_environment !== "production" || values.onboarding_experiment_id !== id) continue;
      // The assignment ID selects the test. The matching Welcome record supplies the clock.
      const records = [assignments.get(`${appUserId}|${ONBOARDING_EXPERIMENT}`), assignments.get(`${appUserId}|${CURRENT_ONBOARDING_OUTCOMES}`)];
      const record = records.find((item) => item?.variant === values.onboarding_variant && item?.paywall === item?.variant);
      if (record && record.assignedAt <= asOf) enrolled.push({ install, flow: record.variant, at: record.assignedAt });
    }
    const labels = Object.fromEntries(routes.map(({ key, label }) => [key, label]));
    const rows = routes.map(({ key }) => {
      const arm = enrolled.filter((entry) => entry.flow === key);
      const conversions = versionCohortConversionsWithDay8(arm.map(({ install }) => ({ ...install, appVersion: "0" })),
        events, attributes, 0, asOf + 1, asOf, new Map(arm.map(({ install, at }) => [install.appUserId, at]))).get("0") ?? emptyVersionConversions();
      return { version: key, installs: arm.length, tracked: arm.length, variants: [], conversions, run: observedExperimentRun(arm.map(({ at }) => at), asOf) };
    });
    return { id, title, labels, rows, status: enrolled.length ? "ready" as const : "empty" as const, warnings: [] };
  });
  const members: Member[] = eligible
    .flatMap((install) => {
      const values = attributes.get(install.appUserId);
      if (!values || values.versy_tracking_environment !== "production") return [];
      const experiment = values.onboarding_experiment_id;
      const adRouted = experiment === VERSY_META_ONBOARDING_EXPERIMENT;
      if (!adRouted && experiment !== "scroll_the_bible_v1" && experiment !== VERSY_ONBOARDING_EXPERIMENT
        && experiment !== VERSY_WIDGET_SCROLL_ONBOARDING_EXPERIMENT && experiment !== VERSY_WIDGET_ONBOARDING_EXPERIMENT
        && experiment !== VERSY_WIDGET_LEARN_EXPERIMENT && experiment !== VERSY_WIDGET_PREVIOUS_LEARN_EXPERIMENT
        && experiment !== VERSY_WIDGET_FRANCE_LEARN_EXPERIMENT && experiment !== VERSY_VERSO_EXPERIMENT) return [];
      const variant = values.onboarding_variant === "scroll_the_bible" ? "bible_scroll"
        : values.onboarding_variant === "scroll_the_bible_animations" ? "bible_scroll_animations"
        : values.onboarding_variant === "scroll_the_bible_videos" ? "bible_scroll_videos"
        : versyWidgetPaywallAccess(values);
      if (!variant) return [];
      const enrollment = assignments.get(`${install.appUserId}|${ONBOARDING_EXPERIMENT}`);
      if (adRouted || values[VERSY_ONBOARDING_ASSIGNMENT_ATTRIBUTE] !== undefined) {
        // Price attributes can change on upgrade. Keep the original Welcome
        // time so earlier trials and direct purchases retain their attribution.
        if (!enrollment || enrollment.variant !== values.onboarding_variant || enrollment.paywall !== enrollment.variant) {
          invalidEnrollments++;
          return [];
        }
      }
      const assignedAt = enrollment?.assignedAt ?? Number(values.yearly_price_assigned_at);
      if (!Number.isFinite(assignedAt) || assignedAt <= 0 || assignedAt > asOf) { invalidTimes++; return []; }
      return [{ install, variant, start: Math.max(install.installedAt, assignedAt) }];
    });
  const observed = events.filter((event) => Number.isFinite(event.eventTs) && event.eventTs <= asOf);
  const chains = new Map<string, Event[]>();
  for (const event of observed) {
    if (!event.originalTransactionId) continue;
    const chain = chains.get(event.originalTransactionId) ?? [];
    chain.push(event); chains.set(event.originalTransactionId, chain);
  }
  const byUser = new Map<string, Event[][]>();
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.eventTs - b.eventTs || b.attributionTs - a.attributionTs);
    const first = chain.find((event) => event.name === "initial_purchase" && !event.isRefund && event.appUserId);
    if (!first) continue;
    const owned = byUser.get(first.appUserId) ?? [];
    owned.push(chain); byUser.set(first.appUserId, owned);
  }
  const checkpoints: VersyPaywallComparison["checkpoints"] = {};
  const rows = Object.keys(LABELS).map((variant) => {
    const selected = members.filter((member) => member.variant === variant);
    const conversions = versionCohortConversions(selected.map(({ install }) => ({ ...install, appVersion: "0" })),
      observed, attributes, 0, asOf + 1, asOf, new Map(selected.map((m) => [m.install.appUserId, m.start]))).get("0")
      ?? emptyVersionConversions();
    checkpoints[variant] = ([24, 48] as const).map((hours) => {
      const eligible = selected.filter((m) => m.start + hours * 3_600_000 <= asOf);
      const result: VersyPaywallCheckpoint = { hours, installs: eligible.length, trials: 0,
        uncancelledTrials: 0, paid: 0, uncancelledOrPaid: 0, missingMoney: false, missingTrialExpiry: false };
      for (const member of eligible) {
        const cutoff = member.start + hours * 3_600_000;
        let trial = false, uncancelled = false, paid = false;
        for (const chain of byUser.get(member.install.appUserId) ?? []) {
          const first = chain.find((event) => event.name === "initial_purchase" && !event.isRefund);
          if (!first || first.eventTs < member.start || first.eventTs > cutoff) continue;
          const throughCheckpoint = chain.filter((event) => event.eventTs >= first.eventTs && event.eventTs <= cutoff);
          if (first.periodType === "trial") {
            trial = true;
            if (!Number.isFinite(first.expiresAt) || first.expiresAt <= first.eventTs) result.missingTrialExpiry = true;
            // Follow each trial's recorded expiry, including its length and daylight-saving changes.
            if (first.expiresAt > cutoff && !throughCheckpoint.some((event) => event.name === "cancellation" || event.isRefund)) uncancelled = true;
          }
          for (const event of throughCheckpoint) {
            if (event.isRefund || event.periodType === "trial" || !isMobileMoneyEvent(event)) continue;
            if (event.netProceeds == null || !Number.isFinite(event.netProceeds)) result.missingMoney = true;
            else if (event.netProceeds > 0) paid = true;
          }
        }
        if (trial) result.trials++;
        if (uncancelled) result.uncancelledTrials++;
        if (paid) result.paid++;
        if (uncancelled || paid) result.uncancelledOrPaid++;
      }
      return result;
    });
    return { version: variant, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
      run: observedExperimentRun(selected.map(({ start }) => start), asOf) };
  });
  const noteExperiment = buildVersyNoteReport(installs, events, attributes, 0, asOf + 1, asOf, "assignment");
  return { noteExperiment, onboardingExperiments, scrollAccess: buildVersyScrollAccessComparison(installs, events, attributes, asOf),
    status: rows.some((row) => row.installs > 0) ? "ready" : "empty", asOf, rows, labels: LABELS, checkpoints,
    warnings: [
      ...(invalidTimes ? [`${invalidTimes} assignments with missing or invalid dates were excluded.`] : []),
      ...(invalidEnrollments ? [`${invalidEnrollments} invalid original onboarding records were excluded.`] : []),
    ] };
}
