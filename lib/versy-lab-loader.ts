import "server-only";
import { analyticsSnapshot } from "@/lib/analytics-snapshot";
import { getVersyLabProceeds, querySuperwall } from "@/lib/mobile-app-analytics";
import { labSql, parseLabRows, type LabReport } from "@/lib/versy-lab-report";
import { proceedsRows, releaseProgress } from "@/lib/versy-lab-readiness";
import { overlaps } from "@/lib/versy-lab-overlap";
import { labRuns } from "@/lib/versy-lab";
import { labMaxAge } from "@/lib/product-pulse";
import { labKey, type LabSource } from "@/lib/versy-lab-snapshots";

export function loadLabReport(platform: "ios" | "android", source: LabSource | "combinations") {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) throw Error("Missing Superwall configuration");
  const runs = labRuns.filter(run => run.platform === platform &&
    (source === "release" ? !run.report : source === "journey" ? run.report === "journey" : run.report === "pricing" || run.report === "paywalls"));
  return analyticsSnapshot<LabReport>(labKey(platform, source), async () => {
    const now = Date.now();
    const asOf = new Date(now).toISOString();
    if (source === "combinations") {
      const raw = await querySuperwall<Record<string, unknown>>(labSql(platform, now, true, true), 25476, key);
      const pairs = overlaps(raw, labRuns.filter(run => run.platform === platform));
      return {status: "ready", rows: [], pairs, asOf};
    }
    if (source === "proceeds") {
      const app = await getVersyLabProceeds(platform, key, now);
      const rows = proceedsRows(runs, app);
      if (!rows.length) throw Error("No proceeds report");
      return {status: "ready", rows, progress: releaseProgress(runs.filter(r => rows.some(row => row.experiment === r.id)), rows, now), asOf};
    }
    const rows = parseLabRows(await querySuperwall<Record<string, unknown>>(labSql(platform, now, source === "journey"), 25476, key), platform);
    return {status: "ready", rows, progress: releaseProgress(runs, rows, now), asOf};
  }, {maxAgeMs: source === "combinations" ? labMaxAge : 0});
}

export async function refreshLabPlatform(platform: "ios" | "android") {
  // Independent sources keep their own last good result if a provider fails.
  const results = await Promise.allSettled((["release", "journey", "proceeds"] as const)
    .map(source => loadLabReport(platform, source)));
  const updates = results.map(result => {
    if (result.status !== "fulfilled" || !result.value.snapshotUpdatedAt) throw Error("Lab refresh incomplete");
    return result.value.snapshotUpdatedAt;
  });
  return { snapshotUpdatedAt: updates.sort()[0] };
}
