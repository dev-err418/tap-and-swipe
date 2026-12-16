const site = "https://analytics.versyapp.com";
const origin = "https://tap-and-swipe.com";
const privateHeaders = {
  "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow, noarchive",
  "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer",
  "Strict-Transport-Security":"max-age=31536000",
};

function signIn(error: string | null, platform: string) {
  const hint = error === "denied" ? "This Discord account doesn’t have access."
    : error ? "Sign-in didn’t finish. Please try again." : "Sign in with the Discord account that has access.";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>Versy · Product pulse</title>
    <style>*{box-sizing:border-box}body{margin:0;display:grid;place-items:center;min-height:100dvh;background:#131313;color:#f5f5f5;font:14px/1.5 system-ui}
    main{width:min(380px,92vw);padding:32px;background:#1b1b1b;border:1px solid #363636;border-radius:16px}
    strong{color:#aaa;font-weight:500}h1{font-size:26px;margin:6px 0;letter-spacing:-.03em}p{color:#bbb;margin:0 0 24px}
    a{display:block;color:white;text-decoration:none;background:#5059dc;padding:12px;border-radius:9px;text-align:center;font-weight:600}a:hover{background:#626af1}</style>
    </head><body><main><strong>Versy</strong><h1>Product pulse</h1><p>${hint}</p>
    <a href="/api/auth/discord${platform ? "?platform="+platform : ""}">Continue with Discord</a></main></body></html>`, {
    headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8",
      "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"},
  });
}

const gateway = {
  async fetch(request: Request, env: { PULSE_KEY?: string }) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const failure = (status: number) => new Response(null,{status,headers:privateHeaders});
    if (url.origin !== site || !["GET","HEAD"].includes(request.method)) return failure(404);
    if (!env.PULSE_KEY) return failure(503);
    const platform = ["ios","android"].find(p=>p===searchParams.get("platform")) ?? "";
    const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/)
      .filter(c => /^__Host-pulse-(state|session)=[\w.-]+$/.test(c));
    const session = cookies.some(c => c.startsWith("__Host-pulse-session="));
    if (pathname === "/login" || (pathname === "/" && !session)) return signIn(searchParams.get("error"),platform);
    if (pathname === "/analytics") return Response.redirect(site + "/" + (platform ? "?platform="+platform : ""),302);
    const asset = /^\/_next\/static\/[\w./~-]+$/.test(pathname);
    const dashboard = pathname === "/";
    const report = pathname === "/api/analytics/versy-lab";
    const login = pathname === "/api/auth/discord";
    const callback = pathname === "/api/auth/discord/callback";
    if (!asset && !dashboard && !report && !login && !callback) return failure(404);
    if (report && !session) return failure(401);
    const target = new URL(origin);
    target.pathname = dashboard ? "/analytics" : login ? "/api/versy-pulse/login"
      : callback ? "/api/versy-pulse/callback" : pathname;
    if (platform) target.searchParams.set("platform",platform);
    for (const key of callback ? ["code","state","error","iss"] : report ? ["source"] : []) {
      if (searchParams.has(key)) target.searchParams.set(key,searchParams.get(key)!);
    }
    const response = await fetch(target, {method:request.method,redirect:"manual",
      headers:asset ? {} : {"x-versy-pulse":env.PULSE_KEY, cookie:cookies.join("; "), "cache-control":"no-store"}});
    if (asset) return response.status === 200 ? response : failure(404);
    const location = response.headers.get("location");
    if (location) {
      const dest = new URL(location,site);
      if (dest.origin !== site && !(login && dest.origin === "https://discord.com" && dest.pathname === "/oauth2/authorize")) return failure(502);
    }
    const result = new Response(response.body,response);
    for (const [name,value] of Object.entries(privateHeaders)) result.headers.set(name,value);
    return result;
  },
};

export default gateway;
