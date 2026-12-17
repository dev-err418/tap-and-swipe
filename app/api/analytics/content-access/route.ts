import { getPulseViewer } from "@/lib/analytics-session";

export const dynamic = "force-dynamic";
export async function GET() {
  const owner = (await getPulseViewer())?.canManage;
  return new Response(null, {
    status: owner ? 204 : 401,
    headers: { "Cache-Control": "private, no-store" },
  });
}
