import { observations, type RadarReel as Reel, type Frame } from "../lib/versy-content/frames";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, rename } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { cloudInstalls, importInstalls } from "../lib/versy-content/installs";
import type { Studio } from "../lib/versy-content/model";

const file = "cloudflare/versy-content/.wrangler/radar-minute";
type Send = (path: string, body?: unknown) => Promise<unknown>;
type Report = { start: number; end: number; counts: string };

async function pull(send: Send) {
  const studio = (await send("list")) as Studio;
  if (studio.enabled || studio.accounts.length) throw Error("Mirror requires a disconnected studio");
  let cursor = Number(
    await readFile(file, "utf8").catch((e) => {
      if (e.code === "ENOENT") return "0";
      throw e;
    }),
  );
  let minutes = 0;
  for (;;) {
    const end = (await cloudInstalls())?.end ?? 0;
    if (!Number.isSafeInteger(cursor) || !Number.isSafeInteger(end)) throw Error("Invalid mirror cursor");
    const sql = [
      "SELECT id,code,published,title,account FROM reels",
      "SELECT minute,sampled,counters FROM frames WHERE minute>" + cursor + " ORDER BY minute LIMIT 720",
      "SELECT start,end,counts FROM reports WHERE end>" + end + " ORDER BY slot",
      "SELECT source,attempted,status FROM health",
    ].join(";");
    const { stdout } = await promisify(execFile)(
      "npx",
      [
        "--offline",
        "--yes",
        "wrangler@4.175.0",
        "d1",
        "execute",
        "versy-reel-radar",
        "--remote",
        "--config",
        "cloudflare/reel-radar/wrangler.jsonc",
        "--json",
        "--command",
        sql,
      ],
      { timeout: 90000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, WRANGLER_HIDE_BANNER: "true" } },
    ).catch(() => {
      throw Error("Cloudflare read failed. Check Wrangler sign-in.");
    });
    const result = JSON.parse(stdout);
    if (result.length !== 4 || !result.every((r: { success: boolean }) => r.success))
      throw Error("Incomplete radar read");
    const reels: Reel[] = result[0].results,
      frames: Frame[] = result[1].results,
      reports: Report[] = result[2].results;
    for (const row of observations(reels, frames)) await send("archive", row);
    if (reports.length)
      await importInstalls(
        reports.map(({ start, end, counts }) => ({ start, end, counts: JSON.parse(counts) })),
      );
    if (frames.length) {
      minutes += frames.length;
      cursor = frames.at(-1)!.minute;
      const tmp = file + "." + process.pid;
      await writeFile(tmp, String(cursor), { mode: 0o600 });
      await rename(tmp, file);
    }
    if (frames.length < 720) return { minutes, cursor, health: result[3].results };
  }
}

export async function mirror(send: Send, watch: boolean) {
  if (!watch) return pull(send);
  for (;;) {
    try {
      const result = await pull(send);
      if (result.minutes || result.health.some((h: { status: string }) => h.status !== "ok"))
        console.log(JSON.stringify(result));
    } catch {
      console.error("Reel Radar mirror unavailable. Retrying in one minute.");
    }
    await delay(60000);
  }
}
