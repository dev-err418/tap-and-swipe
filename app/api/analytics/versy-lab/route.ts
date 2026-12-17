import { NextRequest, NextResponse } from "next/server";
import { getPulseViewer } from "@/lib/analytics-session";
import { analyticsSnapshot } from "@/lib/analytics-snapshot";
import { getVersyLabProceeds, querySuperwall } from "@/lib/mobile-app-analytics";
import { labSql, parseLabRows, type LabReport } from "@/lib/versy-lab-report";
import { proceedsRows, releaseProgress } from "@/lib/versy-lab-readiness";
import { overlaps } from "@/lib/versy-lab-overlap";
import { labRuns } from "@/lib/versy-lab";
import { labMaxAge } from "@/lib/product-pulse";
import { labKey } from "@/lib/versy-lab-snapshots";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!(await getPulseViewer())?.canManage) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  const platform = request.nextUrl.searchParams.get("platform");
  if (platform !== "ios" && platform !== "android") return NextResponse.json({error: "Invalid platform"}, {status: 400});
  const source = request.nextUrl.searchParams.get("source") ?? "release";
  if (!["release", "journey", "proceeds", "combinations"].includes(source)) return NextResponse.json({error: "Invalid source"}, {status: 400});
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  const runs = labRuns.filter(run => run.platform === platform &&
    (source === "release" ? !run.report : source === "journey" ? run.report === "journey" : run.report === "pricing" || run.report === "paywalls"));
  const report: LabReport = key ? await analyticsSnapshot<LabReport>(labKey(platform, source), async () => {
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
  }, {maxAgeMs: labMaxAge}).catch(() => {
    console.error("versy_lab_read_failed", {platform, source});
    return {status: "unavailable" as const, rows: [], asOf: ""};
  }) : {status: "setup_required", rows: [], asOf: ""};
  const stale = report.status === "ready" && Date.now() - Date.parse(report.asOf) > 10 * 60_000;
  const progress = stale && report.progress ? Object.fromEntries(Object.entries(report.progress).map(([id, stats]) =>
    [id, {...stats, previews: {}, estimatedDaysRemaining: null, estimatedCompletionAt: null}])) : report.progress;
  return NextResponse.json({...report, progress, stale}, {headers: {"Cache-Control": "private, no-store"}});
}
