import type { PaywallAttribute } from "./native-paywall-analytics";
import { parseScalarAssignment } from "./versy-android-experiments";

export function versyReleaseAttribute(experiment: string) {
  return `versy_release_${experiment}`;
}

export function parseVersyReleaseAssignment(row: PaywallAttribute, experiment: string, variants: readonly string[],
  from: number, asOf: number) {
  if (!row.appUserId || row.key !== versyReleaseAttribute(experiment)) return null;
  const record = parseScalarAssignment(row.value);
  if (record?.schema !== 1 || record.environment !== "production" || record.experiment !== experiment) return null;
  const assignment = record.assignment as Record<string, unknown> | undefined;
  if (typeof assignment?.variant !== "string" || !variants.includes(assignment.variant)
    || typeof assignment.enrolledAt !== "number" || !Number.isFinite(assignment.enrolledAt)
    || assignment.enrolledAt < from || assignment.enrolledAt >= asOf) return null;
  return {
    user: row.appUserId, variant: assignment.variant, enrolledAt: Math.trunc(assignment.enrolledAt),
    sessions: assignment.sessions, firstSessionAt: assignment.firstSessionAt, widgetInstalledAt: assignment.widgetInstalledAt,
  };
}
