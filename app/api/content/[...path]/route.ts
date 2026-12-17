import { getPulseViewer } from "@/lib/analytics-session";
import { readInstalls } from "@/lib/versy-content/installs";

// Production requests terminate at the Pulse gateway. This loopback bridge
// targets only the local Wrangler emulator, never a production service.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const host = req.headers.get("host") ?? "";
  if (
    process.env.NODE_ENV !== "development" ||
    !/^(?:localhost|127\.0\.0\.1):\d+$/.test(host) ||
    !(await getPulseViewer())?.canManage
  )
    return new Response(null, { status: 404 });
  if (url.pathname === "/api/content/installs") return Response.json(await readInstalls());
  const headers = new Headers({ "x-studio-owner": "1" });
  for (const name of ["content-type", "range"])
    if (req.headers.has(name)) headers.set(name, req.headers.get(name)!);
  headers.set("accept-encoding", "identity");
  const response = await fetch("http://127.0.0.1:8787" + url.pathname + url.search, {
    method: req.method,
    headers,
    cache: "no-store",
    redirect: "error",
  });
  const result = new Response(response.body, response);
  if (result.headers.has("content-encoding")) {
    result.headers.delete("content-encoding");
    result.headers.delete("content-length");
  }
  return result;
}
