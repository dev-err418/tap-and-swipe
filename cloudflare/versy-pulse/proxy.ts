import { site, origin } from "./passkeys";
import { privateHeaders } from "./signin";

const icon = "/community-icons/versy.png";

// Forward only sessions already verified by the gateway.
const proxy = {
  async fetch(
    request: Request,
    env: { PULSE_KEY?: string; CONTENT?: { fetch(req: Request): Promise<Response> } },
    verifiedSession?: string,
  ) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const failure = (status: number) => new Response(null, { status, headers: privateHeaders });
    const content = pathname.startsWith("/api/content/");
    if (
      url.origin !== site ||
      !(["GET", "HEAD"].includes(request.method) || (content && request.method === "POST"))
    )
      return failure(404);
    if (!env.PULSE_KEY) return failure(503);
    const platform = ["ios", "android"].find((p) => p === searchParams.get("platform")) ?? "";
    const session = verifiedSession ? "__Host-pulse-session=" + verifiedSession : "";
    if (content) {
      const headers = new Headers();
      const bearer = request.headers.get("authorization");
      const pull = pathname.startsWith("/api/content/pull/");
      if (pull) return failure(404);
      if (request.method === "POST" && !bearer) return failure(403);
      if (bearer) headers.set("authorization", bearer);
      else {
        if (!session) return failure(401);
        const access = await fetch(origin + "/api/analytics/content-access", {
          redirect: "manual",
          headers: { "x-versy-pulse": env.PULSE_KEY, cookie: session, "cache-control": "no-store" },
        });
        if (access.status !== 204) return failure(access.status === 401 ? 401 : 503);
        headers.set("x-studio-owner", "1");
      }
      if (!env.CONTENT) return failure(503);
      for (const field of ["content-type", "content-length", "range"]) {
        const value = request.headers.get(field);
        if (value) headers.set(field, value);
      }
      const upstream = await env.CONTENT.fetch(new Request(request, { headers }));
      const result = new Response(upstream.body, upstream);
      for (const [name, value] of Object.entries(privateHeaders)) result.headers.set(name, value);
      return result;
    }
    const dashboard = pathname === "/";
    const tools = ["content", "meta-ads", "reel-radar"];
    const pageTool = tools.find((t) => pathname === "/" + t);
    if ((dashboard || pageTool) && !session) return failure(401);
    if (pathname === "/analytics")
      return Response.redirect(site + "/" + (platform ? "?platform=" + platform : ""), 302);
    const favicon = pathname === icon || pathname === "/favicon.ico";
    const asset = favicon || /^\/_next\/static\/[\w./~-]+$/.test(pathname);
    const ads = pathname === "/api/analytics/meta-ads";
    const report = ads || pathname === "/api/analytics/versy-lab";
    if (!asset && !dashboard && !pageTool && !report) return failure(404);
    if (report && !session) return failure(401);
    const target = new URL(origin);
    target.pathname = favicon ? icon : dashboard ? "/analytics" : pathname;
    if (ads && searchParams.get("refresh") === "1") target.searchParams.set("refresh", "1");
    else if (platform && !pageTool && !ads && !asset) target.searchParams.set("platform", platform);
    if (report && !ads && searchParams.has("source"))
      target.searchParams.set("source", searchParams.get("source")!);
    const response = await fetch(target, {
      method: request.method,
      redirect: "manual",
      headers: asset ? {} : { "x-versy-pulse": env.PULSE_KEY, cookie: session, "cache-control": "no-store" },
    });
    if (asset) return response.status === 200 ? response : failure(404);
    const location = response.headers.get("location");
    if (location) {
      const dest = new URL(location, site);
      if (dest.origin !== site) return failure(502);
    }
    const result = new Response(response.body, response);
    for (const [name, value] of Object.entries(privateHeaders)) result.headers.set(name, value);
    return result;
  },
};

export default proxy;
