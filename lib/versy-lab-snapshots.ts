import { createHash } from "node:crypto";
import { analyticsSnapshot } from "./analytics-snapshot";
import { labRuns } from "./versy-lab";
import type { LabReport } from "./versy-lab-report";

const revision = createHash("sha256").update(JSON.stringify(labRuns)).digest("hex").slice(0, 16);
export const labKey = (platform: string, source: string) => `versy-lab:v16:${revision}:${platform}:${source}`;

export type LabSource = "release" | "journey" | "proceeds";
export type LabSnapshots = Partial<Record<`${"ios" | "android"}-${LabSource}`, LabReport>>;

// Serve warm reports in the owner-only page. Missing or expired reports still
// load independently, so a slow query can't delay another platform or source.
export async function savedLabReports(): Promise<LabSnapshots> {
  const reports: LabSnapshots = {};
  if (!process.env.SUPERWALL_VERSY_API_KEY?.trim()) return reports;
  const sources = ["release", "journey", "proceeds"] as const;
  await Promise.all((["ios", "android"] as const).flatMap(platform => sources.map(async source => {
    const report = await analyticsSnapshot.peek<LabReport>(labKey(platform, source));
    if (report?.status === "ready" && Date.now() - Date.parse(report.asOf) < 15 * 60_000) {
      reports[`${platform}-${source}`] = displayLabReport(report);
    }
  })));
  return reports;
}

export function displayLabReport(report: LabReport): LabReport {
  const stale = report.status === "ready" && (report.stale === true || Date.now() - Date.parse(report.asOf) > 10 * 60_000);
  const progress = stale && report.progress ? Object.fromEntries(Object.entries(report.progress).map(([id, stats]) =>
    [id, {...stats, previews: {}, estimatedDaysRemaining: null, estimatedCompletionAt: null}])) : report.progress;
  return { ...report, progress, stale };
}
