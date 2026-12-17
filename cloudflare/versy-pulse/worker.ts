const site = "https://analytics.versyapp.com";
const origin = "https://tap-and-swipe.com";
const icon = "/community-icons/versy.png";
const privateHeaders = {
  "Cache-Control":"private, no-store", "X-Robots-Tag":"noindex, nofollow, noarchive",
  "X-Content-Type-Options":"nosniff", "Referrer-Policy":"no-referrer",
  "Strict-Transport-Security":"max-age=31536000",
};

// Inline the Simple Icons Discord mark so the signed-out page needs no assets or scripts.
const discordIcon = '<svg xmlns="http://www.w3.org/2000/svg" width="17" height="17" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"></path></svg>';

function signIn(error: string | null, platform: string, tool: string) {
  const hint = error === "denied" ? "This Discord account doesn’t have access."
    : error ? "Sign-in didn’t finish. Please try again." : "";
  const query = tool ? "?tool="+tool : platform ? "?platform="+platform : "";
  return new Response(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <title>Versy · Sign in</title>
    <link rel="icon" type="image/png" href="${icon}">
    <link rel="apple-touch-icon" href="${icon}">
    <style>
      :root {
        color-scheme: light dark;
        --background: light-dark(#f6f6f6, #0a0a0a);
        --foreground: light-dark(#171717, #fafafa);
        --card: light-dark(#fff, #171717);
        --muted: light-dark(#f4f4f4, #262626);
        --border: light-dark(#e5e5e5, #303030);
        --input: light-dark(#d9d9d9, #454545);
      }
      body {
        margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center;
        background: var(--background); color: var(--foreground); font: 500 14px/20px system-ui, sans-serif;
      }
      main { position: relative; }
      a {
        display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 9px;
        border: 1px solid var(--border); background: var(--card); color: inherit; text-decoration: none;
      }
      a:hover, a:focus-visible { background: var(--muted); border-color: var(--input); }
      a:focus-visible { outline: 2px solid currentColor; outline-offset: 3px; }
      p { position: absolute; left: 50%; transform: translateX(-50%); width: min(320px,90vw); text-align: center;
        font-size: 13px; font-weight: 400; color: light-dark(#666,#a3a3a3); }
    </style>
  </head>
  <body>
    <main>
      <a href="/api/auth/discord${query}">${discordIcon}Continue with Discord</a>
      ${hint ? `<p role="alert">${hint}</p>` : ""}
    </main>
  </body>
</html>`, {
    headers:{...privateHeaders,"Content-Type":"text/html; charset=utf-8",
      "Content-Security-Policy":"default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'"},
  });
}

const gateway = {
  async fetch(request: Request, env: { PULSE_KEY?: string; CONTENT?: {fetch(req:Request):Promise<Response>} }) {
    const url = new URL(request.url);
    const { pathname, searchParams } = url;
    const failure = (status: number) => new Response(null,{status,headers:privateHeaders});
    const content=pathname.startsWith("/api/content/");
    if (url.origin !== site || !(["GET","HEAD"].includes(request.method) || (content && request.method==="POST"))) return failure(404);
    if (!env.PULSE_KEY) return failure(503);
    const platform = ["ios","android"].find(p=>p===searchParams.get("platform")) ?? "";
    const cookies = (request.headers.get("cookie") ?? "").split(/;\s*/)
      .filter(c => /^__Host-pulse-(state|session)=[\w.-]+$/.test(c));
    const session = cookies.some(c => c.startsWith("__Host-pulse-session="));
    if(content) {
      const headers = new Headers();
      const bearer = request.headers.get("authorization");
      const pull = pathname.startsWith("/api/content/pull/");
      const installs = pathname === "/api/content/installs";
      if(request.method==="POST" && !bearer) return failure(403);
      if(bearer && !installs) headers.set("authorization",bearer);
      else if(!pull) {
        if(!session) return failure(401);
        const access = await fetch(origin+"/api/analytics/content-access"+(installs?"?report=installs":""),{
          redirect:"manual",headers:{"x-versy-pulse":env.PULSE_KEY,cookie:cookies.join("; "),"cache-control":"no-store"},
        });
        if(installs && access.status===200) return access;
        if(access.status!==204) return failure(access.status===401?401:503);
        headers.set("x-studio-owner","1");
      }
      if(!env.CONTENT) return failure(503);
      for(const field of ["content-type","content-length","range"]) {
        const value=request.headers.get(field);
        if(value) headers.set(field,value);
      }
      const upstream=await env.CONTENT.fetch(new Request(request,{headers}));
      const result=new Response(upstream.body,upstream);
      for(const [name,value] of Object.entries(privateHeaders)) result.headers.set(name,value);
      return result;
    }
    const dashboard = pathname === "/";
    const tools = ["content","meta-ads"];
    const pageTool = tools.find(t=>pathname==="/"+t);
    const requestedTool = tools.find(t=>searchParams.get("tool")===t);
    if (pathname === "/login" || ((dashboard || pageTool) && !session)) {
      return signIn(searchParams.get("error"), platform, pageTool ?? requestedTool ?? "");
    }
    if (pathname === "/analytics") return Response.redirect(site + "/" + (platform ? "?platform="+platform : ""),302);
    const favicon = pathname === icon || pathname === "/favicon.ico";
    const asset = favicon || /^\/_next\/static\/[\w./~-]+$/.test(pathname);
    const ads = pathname === "/api/analytics/meta-ads";
    const report = ads || pathname === "/api/analytics/versy-lab";
    const login = pathname === "/api/auth/discord";
    const callback = pathname === "/api/auth/discord/callback";
    if (!asset && !dashboard && !pageTool && !report && !login && !callback) return failure(404);
    if (report && !session) return failure(401);
    const target = new URL(origin);
    target.pathname = favicon ? icon : dashboard ? "/analytics" : login ? "/api/versy-pulse/login"
      : callback ? "/api/versy-pulse/callback" : pathname;
    if (login && requestedTool) target.searchParams.set("tool",requestedTool);
    else if (ads && searchParams.get("refresh")==="1") target.searchParams.set("refresh","1");
    else if (platform && !pageTool && !ads && !asset) target.searchParams.set("platform",platform);
    for (const key of callback ? ["code","state","error","iss"] : report && !ads ? ["source"] : []) {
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
