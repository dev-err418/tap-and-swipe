import type { PaywallAttribute } from "./native-paywall-analytics";
import { parseVersyReleaseAssignment } from "./versy-release-assignment";

export const WIDGET_GUIDE_EXPERIMENT = "versy_widget_guide_v1";
export const WIDGET_GUIDE_WINDOW_MS = 7 * 24 * 60 * 60 * 1_000;

const START = Date.parse("2026-12-07T00:00:00Z");
const VARIANTS = [
  { id: "legacy_half_phone", label: "Previous · Half-phone animations" },
  { id: "continuous_lock_screen", label: "New · Continuous Lock Screen animation" },
] as const;
const variantIds = VARIANTS.map(({ id }) => id);

type Status = "ready" | "empty" | "setup_required" | "unavailable";
type Enrollment = { variant: string; enrolledAt: number; installed: boolean };

export function buildWidgetGuideReport(attributes: PaywallAttribute[], asOf: number, status?: Status) {
  const enrollments = new Map<string, Enrollment | null>();
  for (const row of attributes) {
    const assignment = parseVersyReleaseAssignment(row, WIDGET_GUIDE_EXPERIMENT, variantIds, START, asOf);
    if (!assignment) continue;
    const { user, enrolledAt, variant, widgetInstalledAt } = assignment;
    const installed = typeof widgetInstalledAt === "number" && widgetInstalledAt >= enrolledAt
      && widgetInstalledAt <= Math.min(asOf, enrolledAt + WIDGET_GUIDE_WINDOW_MS);
    const prior = enrollments.get(user);
    if (prior === null || (prior && (prior.variant !== variant || prior.enrolledAt !== enrolledAt))) {
      enrollments.set(user, null);
      continue;
    }
    enrollments.set(user, { variant, enrolledAt, installed: installed || prior?.installed === true });
  }
  const eligible = [...enrollments.values()].filter((row) => row !== null);
  const rows = VARIANTS.map((variant) => {
    const cohort = eligible.filter((row) => row.variant === variant.id);
    const mature = cohort.filter(({ enrolledAt }) => enrolledAt <= asOf - WIDGET_GUIDE_WINDOW_MS);
    const matureInstalled = mature.filter(({ installed }) => installed).length;
    const firstExposure = cohort.reduce((first, { enrolledAt }) => Math.min(first, enrolledAt), asOf);
    return {
      ...variant, allocation: 50, users: cohort.length, installed: cohort.filter(({ installed }) => installed).length,
      matureUsers: mature.length, matureInstalled,
      installRateD7: mature.length ? matureInstalled / mature.length : null,
      firstExposure: cohort.length ? new Date(firstExposure).toISOString() : null,
    };
  });
  return {
    id: WIDGET_GUIDE_EXPERIMENT,
    status: status ?? (eligible.length ? "ready" : "empty"),
    asOf: new Date(asOf).toISOString(),
    rows,
  };
}

export type WidgetGuideReport = ReturnType<typeof buildWidgetGuideReport>;
