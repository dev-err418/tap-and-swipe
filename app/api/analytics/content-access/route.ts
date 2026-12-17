import { getPulseViewer } from "@/lib/analytics-session";
import { readInstalls } from "@/lib/versy-content/installs";

export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!(await getPulseViewer())?.canManage) return new Response(null, { status: 401, headers });
  if (new URL(req.url).searchParams.get("report") !== "installs")
    return new Response(null, { status: 204, headers });
  try {
    return Response.json(await readInstalls(), { headers });
  } catch {
    return Response.json({ error: "Install data unavailable." }, { status: 503, headers });
  }
}
