import { NextRequest, NextResponse } from "next/server";
import { getPulseViewer } from "@/lib/analytics-session";
import type { LabReport } from "@/lib/versy-lab-report";
import { displayLabReport } from "@/lib/versy-lab-snapshots";
import { loadLabReport } from "@/lib/versy-lab-loader";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!(await getPulseViewer())?.canManage) return NextResponse.json({error: "Unauthorized"}, {status: 401});
  const platform = request.nextUrl.searchParams.get("platform");
  if (platform !== "ios" && platform !== "android") return NextResponse.json({error: "Invalid platform"}, {status: 400});
  const source = request.nextUrl.searchParams.get("source") ?? "release";
  if (source !== "release" && source !== "journey" && source !== "proceeds" && source !== "combinations") return NextResponse.json({error: "Invalid source"}, {status: 400});
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  const started = Date.now();
  const report: LabReport & {snapshotUpdatedAt?: string} = key ? await loadLabReport(platform, source).catch(() => {
    console.error("versy_lab_read_failed", {platform, source});
    return {status: "unavailable" as const, rows: [], asOf: ""};
  }) : {status: "setup_required", rows: [], asOf: ""};
  // Snapshot fallback preserves the original report time. A failed reload
  // must not show significance as if it were calculated from live data.
  const fallback = source !== "combinations" && Date.parse(report.snapshotUpdatedAt ?? report.asOf) < started;
  return NextResponse.json(displayLabReport(fallback ? { ...report, stale: true } : report),
    {headers: {"Cache-Control": "private, no-store"}});
}
