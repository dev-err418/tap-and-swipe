import { DAY_8_MS, emptyVersionConversions, versionCohortConversions, versionCohortConversionsWithDay8 } from "./version-cohort-conversions";
import { experimentInstallCohort, EXPERIMENT_MINIMUM_INSTALL_VERSION } from "./app-experiment-cohort";
import type { PaywallCohortComparison } from "./glow-paywall-cohort-comparisons";
import type { MobileAppExperiment, MobileAppExperimentSlice, MobileAppExperimentVariant } from "./mobile-app-analytics";
import { parseScalarAssignment, VERSY_ANDROID_NOTE_ATTRIBUTE, VERSY_ANDROID_NOTE_EXPERIMENT } from "./versy-android-experiments";
import { VERSY_ANDROID_INSTALL_VERSION, type VersyAnalyticsPlatform } from "./versy-analytics-platform";
import { VERSY_VERSO_VARIANT, VERSY_WIDGET_LEARN_ROUTES, VERSY_WIDGET_LEARN_VARIANT } from "./versy-onboarding-routes";
import { observedExperimentRun, observedExperimentTraffic } from "./experiment-run";

export const VERSY_NOTE_EXPERIMENT = "versy_paywall_note_v1";
export const VERSY_NOTE_ATTRIBUTE = "vn1_versy_paywall_note_v1";
const FRANCE_NOTE_ALLOCATION = "1_2";
const VERSY_NOTE_LANGUAGES = ["en", "de", "es", "pt", "fr"] as const;
export const VERSY_NOTE_FLOWS = [
  { key: "bible_widget", label: "Bible Widget" },
  { key: "bible_widget_shorter", label: "Bible Short" },
  { key: VERSY_WIDGET_LEARN_VARIANT, label: "Full Learn" },
  { key: VERSY_VERSO_VARIANT, label: "Verso" },
  { key: "scroll_the_bible", label: "Bible Scroll · Current" },
  { key: "scroll_the_bible_animations", label: "Bible Scroll · Animations" },
  { key: "scroll_the_bible_videos", label: "Bible Scroll · Videos" },
] as const;
const VERSY_FRANCE_NOTE_FLOWS = VERSY_NOTE_FLOWS.filter(({ key }) =>
  key === VERSY_VERSO_VARIANT || VERSY_WIDGET_LEARN_ROUTES.some((route) => route.key === key),
);
export type VersyNoteAssignment = {
  schema: 1; experiment: typeof VERSY_NOTE_EXPERIMENT | typeof VERSY_ANDROID_NOTE_EXPERIMENT; allocation: "20_80" | "50_50" | typeof FRANCE_NOTE_ALLOCATION;
  variant: "control" | "note"; flow: typeof VERSY_NOTE_FLOWS[number]["key"];
  language: typeof VERSY_NOTE_LANGUAGES[number]; assignedAt: number;
  environment: "production"; randomized: true; access: "hard" | "dismissible"; yearlyProduct: string;
  viewedAt?: number; continuedAt?: number; paywallViewedAt?: number; noteRevision?: string;
};
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** No missing-record inference: old users never become controls for the new test. */
export function parseVersyNoteAssignment(values: Record<string, string> | undefined, asOf: number, platform: VersyAnalyticsPlatform = "ios"): VersyNoteAssignment | null {
  const attribute = platform === "android" ? VERSY_ANDROID_NOTE_ATTRIBUTE : VERSY_NOTE_ATTRIBUTE;
  if (!values?.[attribute]) return null;
  try {
    let r: unknown = parseScalarAssignment(values[attribute]);
    if (platform === "android") {
      const routes: Record<string, string> = { widget: "bible_widget", "widget-shorter": "bible_widget_shorter", scroll: "scroll_the_bible" };
      if (!object(r) || r.experiment !== VERSY_ANDROID_NOTE_EXPERIMENT || r.allocation !== "50_50" || r.access !== "dismissible") return null;
      r = { ...r, flow: routes[String(r.flow)] };
    }
    if (!object(r) || r.schema !== 1 || r.experiment !== (platform === "android" ? VERSY_ANDROID_NOTE_EXPERIMENT : VERSY_NOTE_EXPERIMENT) || !["20_80", "50_50", FRANCE_NOTE_ALLOCATION].includes(String(r.allocation))
      || !["control", "note"].includes(String(r.variant))
      || !VERSY_NOTE_FLOWS.some((f) => f.key === r.flow)
      || !VERSY_NOTE_LANGUAGES.some((language) => language === r.language) || r.environment !== "production" || r.randomized !== true
      || !["hard", "dismissible"].includes(String(r.access)) || (platform === "ios" && (typeof r.yearlyProduct !== "string" || !r.yearlyProduct))
      || typeof r.assignedAt !== "number" || !Number.isFinite(r.assignedAt) || r.assignedAt <= 0 || r.assignedAt > asOf) return null;
    if (r.allocation === FRANCE_NOTE_ALLOCATION && !VERSY_FRANCE_NOTE_FLOWS.some(({ key }) => key === r.flow)) return null;
    for (const key of ["viewedAt", "continuedAt", "paywallViewedAt"]) {
      const t = r[key];
      if (t !== undefined && (typeof t !== "number" || !Number.isFinite(t) || t < r.assignedAt || t > asOf)) return null;
    }
    if (r.variant === "control" && (r.viewedAt !== undefined || r.continuedAt !== undefined)) return null;
    if (r.continuedAt !== undefined && (r.viewedAt === undefined || Number(r.continuedAt) < Number(r.viewedAt))) return null;
    if (r.variant === "note" && r.paywallViewedAt !== undefined
      && (r.continuedAt === undefined || Number(r.paywallViewedAt) < Number(r.continuedAt))) return null;
    return { ...r, yearlyProduct: typeof r.yearlyProduct === "string" ? r.yearlyProduct : "" } as VersyNoteAssignment;
  } catch { return null; }
}

type Install = Parameters<typeof versionCohortConversions>[0][number] & { country?: string };
type Events = Parameters<typeof versionCohortConversions>[1];
type NoteMember = { install: Install; assignment: VersyNoteAssignment; cohortDate: number };
type NoteArm = VersyNoteAssignment["variant"];
export type VersyNoteD8Row = {
  flow: VersyNoteAssignment["flow"] | null;
  arm: NoteArm;
  enrolled: number;
  mature: number;
  trials: number;
  paid: number;
  proceeds: number | null;
};
export type VersyNoteReport = {
  overall: PaywallCohortComparison;
  france?: PaywallCohortComparison;
  flows: PaywallCohortComparison;
  imageVersions: PaywallCohortComparison;
  reached: Record<string, { note: number; continued: number; paywall: number }>;
  day8?: { fiftyFifty: VersyNoteD8Row[]; france: VersyNoteD8Row[]; warnings: string[] };
};

const NOTE_ARMS = ["control", "note"] as const;

function buildNoteDay8(members: NoteMember[], events: Events, attributes: Map<string, Record<string, string>>, asOf: number) {
  const key = (allocation: string, flow: VersyNoteAssignment["flow"], arm: NoteArm) => `${allocation}|${flow}|${arm}`;
  const buckets = new Map<string, { version: string; enrolled: number }>();
  const outcomeStarts = new Map<string, number>();
  const cohort = members.map(({ install, assignment }) => {
    const id = key(assignment.allocation, assignment.flow, assignment.variant);
    // The cohort calculator groups by release. Use one numeric group per flow and arm.
    const bucket = buckets.get(id) ?? { version: String(buckets.size), enrolled: 0 };
    bucket.enrolled++;
    buckets.set(id, bucket);
    outcomeStarts.set(install.appUserId, assignment.assignedAt);
    return { ...install, appVersion: bucket.version };
  });
  const metrics = versionCohortConversions(cohort, events, attributes, 0, asOf + 1, asOf, outcomeStarts, DAY_8_MS);
  const flowRows = (allocation: "50_50" | typeof FRANCE_NOTE_ALLOCATION, flows: readonly { key: VersyNoteAssignment["flow"] }[]) => {
    const rows = flows.flatMap(({ key: flow }) => NOTE_ARMS.map((arm): VersyNoteD8Row => {
      const bucket = buckets.get(key(allocation, flow, arm));
      const metric = bucket && metrics.get(bucket.version)?.global;
      return { flow, arm, enrolled: bucket?.enrolled ?? 0, mature: metric?.installs ?? 0,
        trials: metric?.trials ?? 0, paid: metric?.installPaid ?? 0,
        proceeds: metric?.missingProceeds ? null : metric?.proceeds ?? 0 };
    }));
    const totals = NOTE_ARMS.map((arm) => rows.filter((row) => row.arm === arm).reduce((total, row): VersyNoteD8Row => ({
      flow: null, arm, enrolled: total.enrolled + row.enrolled, mature: total.mature + row.mature,
      trials: total.trials + row.trials, paid: total.paid + row.paid,
      proceeds: total.proceeds === null || row.proceeds === null ? null : total.proceeds + row.proceeds,
    }), { flow: null, arm, enrolled: 0, mature: 0, trials: 0, paid: 0, proceeds: 0 } as VersyNoteD8Row));
    return [...rows, ...totals];
  };
  return { fiftyFifty: flowRows("50_50", VERSY_NOTE_FLOWS),
    france: flowRows(FRANCE_NOTE_ALLOCATION, VERSY_FRANCE_NOTE_FLOWS) };
}

/** Before/after image comparison among actual note viewers; never relabel on app upgrade. */
export function buildVersyNoteImageComparison(installs: Install[], events: Events,
  attributes: Map<string, Record<string, string>>, startMs: number, endMs: number, asOf: number, platform: VersyAnalyticsPlatform = "ios"): PaywallCohortComparison {
  let unknownRevision = 0;
  const members = experimentInstallCohort(installs, platform === "android" ? VERSY_ANDROID_INSTALL_VERSION : EXPERIMENT_MINIMUM_INSTALL_VERSION.versy, asOf).flatMap((install) => {
    const assignment = parseVersyNoteAssignment(attributes.get(install.appUserId), asOf, platform);
    if (!assignment || assignment.variant !== "note" || assignment.viewedAt === undefined
      || assignment.viewedAt < startMs || assignment.viewedAt >= endMs) return [];
    const key = assignment.noteRevision === undefined ? "old_note"
      : assignment.noteRevision === "founder_photo_v2" ? "new_note" : null;
    if (!key) { unknownRevision++; return []; }
    return [{ install, key, viewedAt: assignment.viewedAt }];
  });
  const labels = { old_note: "Old note", new_note: "New note" };
  const rows = Object.keys(labels).map((key) => {
    const selected = members.filter((member) => member.key === key);
    const conversions = versionCohortConversions(selected.map(({ install }) => ({ ...install, appVersion: "0" })),
      events, attributes, 0, asOf + 1, asOf,
      new Map(selected.map(({ install, viewedAt }) => [install.appUserId, viewedAt])),
    ).get("0") ?? emptyVersionConversions();
    return { version: key, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
      run: observedExperimentRun(selected.map(({ viewedAt }) => viewedAt), asOf) };
  });
  return { status: rows.some((r) => r.installs > 0) ? "ready" : "empty", rows, labels,
    warnings: unknownRevision ? [`${unknownRevision} note views with an unknown image revision were excluded.`] : [] };
}

export function buildVersyNoteReport(installs: Install[], events: Events, attributes: Map<string, Record<string, string>>,
  startMs: number, endMs: number, asOf = Date.now(), dateBasis: "install" | "assignment" = "install", includeFlows = true,
  platform: VersyAnalyticsPlatform = "ios"): VersyNoteReport {
  let invalid = 0;
  const enrolled = experimentInstallCohort(installs, platform === "android" ? VERSY_ANDROID_INSTALL_VERSION : EXPERIMENT_MINIMUM_INSTALL_VERSION.versy, asOf).flatMap((install) => {
    const values = attributes.get(install.appUserId);
    const assignment = parseVersyNoteAssignment(values, asOf, platform);
    if (!assignment) { if (values?.[platform === "android" ? VERSY_ANDROID_NOTE_ATTRIBUTE : VERSY_NOTE_ATTRIBUTE] && values.versy_tracking_environment !== "development") invalid++; return []; }
    if (assignment.allocation === "20_80") return [];
    const cohortDate = dateBasis === "install" ? install.installedAt : assignment.assignedAt;
    if (cohortDate < startMs || cohortDate >= endMs || cohortDate > asOf) return [];
    return [{ install, assignment, cohortDate }];
  });
  const reached: VersyNoteReport["reached"] = {};
  const compare = (labels: Record<string, string>, group: (r: VersyNoteAssignment) => string,
    allocation?: VersyNoteAssignment["allocation"], reachPrefix = ""): PaywallCohortComparison => {
    const rows = Object.keys(labels).map((key) => {
      const members = enrolled.filter(({ assignment }) => (!allocation || assignment.allocation === allocation) && group(assignment) === key);
      const calculate = platform === "android" || allocation === "50_50" ? versionCohortConversionsWithDay8 : versionCohortConversions;
      const conversions = calculate(
        members.map(({ install, cohortDate }) => ({ ...install, installedAt: cohortDate, appVersion: "0" })), events, attributes,
        startMs, endMs, asOf, new Map(members.map(({ install, assignment }) => [install.appUserId, Math.max(install.installedAt, assignment.assignedAt)])),
      ).get("0") ?? emptyVersionConversions();
      reached[reachPrefix + key] = { note: members.filter((r) => r.assignment.viewedAt !== undefined).length,
        continued: members.filter((r) => r.assignment.continuedAt !== undefined).length,
        paywall: members.filter((r) => r.assignment.paywallViewedAt !== undefined).length };
      return { version: key, installs: conversions.global.installs, tracked: conversions.global.installs, variants: [], conversions,
        run: observedExperimentTraffic(members.map(({ install, assignment }) => Math.max(install.installedAt, assignment.assignedAt)), asOf) };
    });
    return { status: rows.some((r) => r.installs > 0) ? "ready" : "empty", rows, labels,
      warnings: invalid ? [`${invalid} invalid team-note assignments were excluded.`] : [] };
  };
  const flowDefinitions = includeFlows && platform === "android"
    ? VERSY_NOTE_FLOWS.filter(({ key }) => key !== VERSY_WIDGET_LEARN_VARIANT && key !== VERSY_VERSO_VARIANT).slice(0, 3) : [];
  return {
    imageVersions: buildVersyNoteImageComparison(installs, events, attributes, startMs, endMs, asOf, platform),
    overall: compare({ control: "Reviews → paywall · 50%", note: "Reviews → note → paywall · 50%" }, (r) => r.variant, "50_50"),
    france: platform === "ios" ? compare({ control: "Reviews → paywall · 1/3", note: "Reviews → note → paywall · 2/3" },
      (r) => r.variant, FRANCE_NOTE_ALLOCATION, "france_") : undefined,
    flows: compare(Object.fromEntries(flowDefinitions.flatMap(({ key, label }) => [
      [key, label], [`${key}_note`, `${label} + note`],
    ])), (r) => r.flow + (r.variant === "note" ? "_note" : "")),
    reached,
    day8: includeFlows && platform === "ios" ? { ...buildNoteDay8(enrolled, events, attributes, asOf),
      warnings: invalid ? [`${invalid} invalid team-note assignments were excluded.`] : [] } : undefined,
  };
}

type Facts = { installs: Install[]; events: Events; attributes: Map<string, Record<string, string>>; startMs: number; endMs: number };
export function versyNoteExperiment(facts: Facts, asOf = Date.now(), platform: VersyAnalyticsPlatform = "ios"): MobileAppExperiment {
  const report = (installs: Install[], attributes = facts.attributes) => buildVersyNoteReport(installs, facts.events, attributes,
    facts.startMs, facts.endMs, asOf, "assignment", false, platform);
  const slice = (report: VersyNoteReport, key: string, country?: string): MobileAppExperimentSlice => {
    const france = country === "FR" ? report.france : undefined;
    const metric = (france ?? report.overall).rows.find((r) => r.version === key)!.conversions!.global;
    return { users: metric.installs, installs: metric.installs, sessions: 0, completed: report.reached[france ? `france_${key}` : key].paywall,
      trials: metric.trials, converted: metric.paid, paid: metric.installPaid, proceeds: metric.proceeds, day8: metric.day8,
      proceedsVariance: metric.proceedsVariance ?? 0, offerBreakdown: metric.offerBreakdown, realizedAppu: metric.realizedAppu,
      installsD7: 0, proceedsD7: 0, eligibleD7: 0, retainedD7: 0, installsD14: 0, proceedsD14: 0, eligibleD14: 0, retainedD14: 0,
      installsD30: 0, proceedsD30: 0, eligibleD30: 0, retainedD30: 0 };
  };
  const variants = (attributes = facts.attributes): MobileAppExperimentVariant[] => {
    const overall = report(facts.installs, attributes);
    const countries = [...new Set(facts.installs.map((i) => i.country ?? "unknown"))];
    const countryReports = countries.map((country) => [country, report(facts.installs.filter((i) => (i.country ?? "unknown") === country), attributes)] as const);
    return ["control", "note"].map((key) => ({ ...slice(overall, key), key, label: overall.overall.labels[key],
      countries: Object.fromEntries(countryReports.map(([country, comparison]) => [country, slice(comparison, key, country)])) }));
  };
  const languageVariants = Object.fromEntries(VERSY_NOTE_LANGUAGES.map((language) => [language,
    variants(new Map([...facts.attributes].filter(([, attrs]) => parseVersyNoteAssignment(attrs, asOf, platform)?.language === language)))]));
  const checked = report(facts.installs);
  const incomplete = [...checked.overall.rows, ...(checked.france?.rows ?? [])].some((r) => {
    const m = r.conversions!.global;
    return m.missingMoney || m.missingProceeds || m.missingInstallMoney;
  });
  return { unavailableReason: incomplete ? "Some transaction amounts or identities are missing. Results are withheld until the data is complete." : undefined,
    id: platform === "android" ? VERSY_ANDROID_NOTE_EXPERIMENT : VERSY_NOTE_EXPERIMENT,
    title: platform === "android" ? "Team note before paywalls" : "Team note before paywalls · booked results",
    subtitle: platform === "android" ? "50% with note · 50% without · reviews in both variants"
      : "France 2/3 with note · 1/3 without · 50/50 elsewhere",
    planningNote: platform === "android" ? "Includes Android users assigned at the reviews or trial introduction, including exits before the paywall."
      : "France uses the 2:1 test on Verso and the Widget routes. The overall 50/50 comparison includes earlier French assignments. Both comparisons include non-payers and dropouts. This card shows booked proceeds to date. Open Team note A/B test in Data for fixed day-eight results by flow.",
    variants: incomplete ? [] : variants(), languageVariants: incomplete ? {} : languageVariants, randomized: true, scoreMetrics: ["appu", "download_paid"],
    showDay8: platform === "android",
    showUsers: true, showInstalls: false, showTrials: true, showCompletion: true, completionLabel: "Reached paywall",
    paidRateLabel: "Assigned → paid", trialRateLabel: "Assigned → trial" };
}
