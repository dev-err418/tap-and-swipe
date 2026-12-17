import { readReports } from "./reports";
import type { DurableObjectNamespace } from "@cloudflare/workers-types";
import { z } from "zod";
import type { Settings } from "./queue";
import { Invalid, serve, upload } from "./media";
export { StudioQueue } from "./queue";

type Env = Settings & { STUDIO: DurableObjectNamespace; CONTENT_AGENT_SHA256?: string };
const stub = (env: Env) => env.STUDIO.get(env.STUDIO.idFromName("versy"));
async function agent(req: Request, env: Env) {
  const match = /^Bearer ([\w-]{32,128})$/.exec(req.headers.get("authorization") ?? "");
  if (!match || !env.CONTENT_AGENT_SHA256) return false;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(match[1]));
  return (
    Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("") ===
    env.CONTENT_AGENT_SHA256
  );
}
const error = (status: number, message: string) => Response.json({ error: message }, { status });
const worker = {
  async scheduled(_event: unknown, env: Env) {
    const response = await stub(env).fetch("https://queue/tick");
    if (!response.ok) throw Error("Content tick failed");
  },
  async fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    const path = url.pathname.slice("/api/content/".length);
    const media = /^(pull|asset)\/([a-f0-9-]{36})\.mp4$/.exec(path);
    const read = req.method === "GET" || req.method === "HEAD";
    try {
      if (media?.[1] === "pull" && read) return await serve(req, env, media[2], true);
      // No public route. The service binding sets this header only after an owner check.
      if (!(read && req.headers.get("x-studio-owner") === "1") && !(await agent(req, env)))
        return error(401, "Unauthorized");
      if (read && path === "installs" && env.RADAR) {
        const report = await readReports(env.RADAR);
        return report ? Response.json(report) : error(503, "Waiting for first opens.");
      }
      if (media && read) return await serve(req, env, media[2], false);
      if (!read && req.method !== "POST") return error(405, "Unsupported method");
      const size = Number(req.headers.get("content-length"));
      if (!read && !(size > 0 && size <= (path === "part" ? 8388608 : 65536)))
        return error(413, "Invalid upload size");
      if (!read && ["begin", "part", "complete", "abort"].includes(path))
        return Response.json(await upload(req, env, path));
      if (
        !(
          read
            ? ["list", "history", "series"]
            : [
                "source",
                "archive",
                "tag",
                "draft",
                "schedule",
                "preview",
                "cancel",
                "confirm-trial",
                "shared",
                "resolve",
                "sync",
              ]
        ).includes(path)
      )
        return error(404, "Unknown command");
      const response = await stub(env).fetch("https://queue/" + path, {
        method: read ? "GET" : "POST",
        body: read ? undefined : await req.text(),
      });
      return new Response(await response.text(), {
        status: response.status,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
    } catch (e) {
      if (e instanceof Invalid) return error(400, e.message);
      if (e instanceof z.ZodError || e instanceof SyntaxError) return error(400, "Invalid upload parameters");
      return error(503, "Content service unavailable");
    }
  },
};

export default worker;
