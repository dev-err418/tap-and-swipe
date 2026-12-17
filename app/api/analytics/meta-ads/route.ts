import { NextRequest, NextResponse } from "next/server";
import { getPulseViewer } from "@/lib/analytics-session";
import { getMetaAds } from "@/lib/meta-ads/server";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: NextRequest) {
  if (!(await getPulseViewer())?.canManage)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers });
  try {
    return NextResponse.json(await getMetaAds(request.nextUrl.searchParams.get("refresh") === "1"), { headers });
  } catch {
    return NextResponse.json({ error: "Couldn’t load ads. Please retry." }, { status: 503, headers });
  }
}
