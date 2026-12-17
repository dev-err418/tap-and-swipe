import proxy from "./proxy";
import { cookie, passkeys, sessionCookie, site, validSession, type AuthEnv, type Key } from "./passkeys";
import { privateHeaders, signIn } from "./signin";

type Env = AuthEnv & { CONTENT?: { fetch(req: Request): Promise<Response> } };

const gateway = {
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    const { pathname, searchParams } = url;
    const fail = (status: number) => new Response(null, { status, headers: privateHeaders });
    if (url.origin !== site) return fail(404);
    if (!env.PULSE_KEY || !env.AUTH || !env.PULSE_SIGNING_KEY || !env.PULSE_OWNER) return fail(503);
    if (
      pathname.startsWith("/_next/static/") ||
      pathname === "/favicon.ico" ||
      pathname === "/community-icons/versy.png"
    )
      return proxy.fetch(req, env);
    const content = pathname.startsWith("/api/content/");
    if (!env.CONTENT && (content || pathname === "/content" || pathname === "/reel-radar")) return fail(404);
    try {
      const key = await env.AUTH.prepare("SELECT id,public_key,counter,activated FROM passkey").first<Key>();
      if (pathname.startsWith("/passkey/")) return await passkeys(req, env, key);
      if (pathname.startsWith("/api/auth/")) return fail(404);
      if (!["GET", "HEAD"].includes(req.method) && !(content && req.method === "POST")) return fail(404);
      const session = key?.activated && cookie(req, sessionCookie) && (await validSession(req, env, key));
      const page = ["/meta-ads", "/content", "/reel-radar"].find((path) => pathname === path);
      if (pathname === "/login" || (!session && (page || pathname === "/"))) {
        const tool = ["meta-ads", "content", "reel-radar"].find((t) => t === searchParams.get("tool"));
        const platform = ["ios", "android"].find((p) => p === searchParams.get("platform"));
        return signIn(page ?? (tool ? "/" + tool : platform ? "/?platform=" + platform : "/"));
      }
      return proxy.fetch(req, env, session ? cookie(req, sessionCookie) : undefined);
    } catch {
      return fail(503);
    }
  },
};

export default gateway;
