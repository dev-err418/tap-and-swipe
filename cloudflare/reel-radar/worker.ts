import type { D1Database } from "@cloudflare/workers-types";
import { fetchFirstOpens } from "../../lib/versy-content/first-opens";
import { trackedAccounts } from "../../lib/versy-content/markets";
import { hour, minute, trackingWindow, isTracking, type Account } from "../../lib/versy-content/model";

type Env = {
  [name: `INSTAGRAM_TOKEN_${string}`]: string | undefined;
  RADAR: D1Database;
  INSTAGRAM_TOKEN: string;
  SUPERWALL_KEY: string;
};

const day = 24 * hour;
type Media = {
  id: string;
  timestamp: string;
  permalink: string;
  caption?: string;
  media_product_type: string;
  insights?: { data: { name: string; values: { value: number }[] }[] };
};

function failureCode(e: unknown) {
  if (!(e instanceof Error)) return "failed";
  if (
    /^(Graph \d{3}|Superwall unavailable · \d{3}|Invalid minute coverage|Incomplete install coverage)$/.test(
      e.message,
    )
  )
    return e.message;
  const name =
    /^(TypeError|SyntaxError|TimeoutError|Error|ZodError|AbortError|RangeError|ReferenceError)$/.test(e.name)
      ? e.name
      : "unknown";
  const category = [
    "D1_ERROR",
    "D1_TYPE_ERROR",
    "SQLITE",
    "network",
    "fetch",
    "cache",
    "timeout",
    "not supported",
    "not implemented",
    "not defined",
    "JSON",
    "undefined",
    "limit",
    "secret",
    "header",
    "internal error",
    "redirect",
    "Invalid URL",
  ].find((part) => e.message.toLowerCase().includes(part.toLowerCase()));
  const point = e.stack?.match(/worker\.js:(\d+):\d+/)?.[1];
  return [name, category, point].filter(Boolean).join(" ");
}

async function instagram(env: Env, now: number, account: Account) {
  const credential =
    account.id === "17841462956655740" ? env.INSTAGRAM_TOKEN : env[`INSTAGRAM_TOKEN_${account.id}`];
  if (!credential) throw Error("Missing collector secret");
  const since = now - trackingWindow;
  const readings: Record<string, number> = {};
  const metadata = new Map<string, [string, number, string]>();
  let after = "";
  for (let page = 0; page < 10; page++) {
    const url = new URL("https://graph.facebook.com/v27.0/" + account.id + "/media");
    url.searchParams.set(
      "fields",
      "id,media_product_type,permalink,caption,timestamp,insights.metric(views)",
    );
    url.searchParams.set("limit", "50");
    url.searchParams.set("since", String(Math.floor(since / 1000) + 1));
    if (after) url.searchParams.set("after", after);
    const response = await fetch(url, {
      method: "GET",
      headers: { Authorization: "Bearer " + credential },
      signal: AbortSignal.timeout(18000),
      redirect: "manual",
    });
    if (!response.ok) throw Error("Graph " + response.status);
    const { data, paging } = (await response.json()) as {
      data: Media[];
      paging?: { next?: string; cursors?: { after?: string } };
    };
    for (const item of data) {
      const published = Date.parse(item.timestamp);
      if (item.media_product_type !== "REELS" || !isTracking(published, now)) continue;
      const match = item.permalink.match(
        /^https:\/\/(?:www\.)?instagram\.com\/(?:([a-zA-Z0-9._]+)\/)?reels?\/([\w-]+)\/?$/,
      );
      if (match?.[1] && match[1].toLowerCase() !== account.handle) continue;
      const code = match?.[2];
      if (!code || !/^\d+$/.test(item.id)) continue;
      const title =
        item.caption
          ?.split(/\n|\s+#/)[0]
          .trim()
          .slice(0, 90) || "Instagram Reel";
      metadata.set(item.id, [code, published, title]);
      const views = item.insights?.data.find((m) => m.name === "views")?.values[0]?.value;
      if (typeof views === "number" && Number.isSafeInteger(views) && views >= 0) readings[item.id] = views;
    }
    const next = paging?.cursors?.after;
    if (!paging?.next || !next || after === next || !data.length) break;
    after = next;
  }
  const sampled = Date.now();
  for (const [id, [, published]] of metadata) {
    if (!isTracking(published, sampled)) {
      metadata.delete(id);
      delete readings[id];
    }
  }
  const known = await env.RADAR.prepare("SELECT id FROM reels WHERE account=? AND published>?")
    .bind(account.id, sampled - trackingWindow)
    .all<{ id: string }>();
  const missing = new Set(
    [...known.results.map((p) => p.id), ...metadata.keys()].filter((id) => readings[id] === undefined),
  );
  const existing = new Set(known.results.map((p) => p.id));
  const batch = [...metadata]
    .filter(([id]) => !existing.has(id))
    .map(([id, [code, ts, title]]) =>
      env.RADAR.prepare(
        "INSERT OR IGNORE INTO reels(id,code,published,title,account) VALUES(?,?,?,?,?)",
      ).bind(id, code, ts, title, account.id),
    );
  batch.push(
    env.RADAR.prepare(
      `INSERT INTO frames(minute,sampled,counters,missing) VALUES(?,?,?,?)
      ON CONFLICT(minute) DO UPDATE SET counters=json_patch(frames.counters,excluded.counters),
      missing=frames.missing+excluded.missing`,
    ).bind(Math.floor(sampled / minute), sampled, JSON.stringify(readings), missing.size),
  );
  await env.RADAR.batch(batch);
  return missing.size ? "partial" : "ok";
}

async function opens(env: Env, now: number) {
  const last = await env.RADAR.prepare("SELECT end FROM reports ORDER BY slot DESC LIMIT 1").first<number>(
    "end",
  );
  if (last && now - last < 30 * minute) return;
  const report = await fetchFirstOpens(env.SUPERWALL_KEY);
  await env.RADAR.prepare(
    `INSERT INTO reports(slot,start,end,counts) VALUES(?,?,?,?)
    ON CONFLICT(slot) DO UPDATE SET start=excluded.start,end=excluded.end,counts=excluded.counts
    WHERE excluded.end>reports.end`,
  )
    .bind(Math.floor(report.end / (6 * hour)), report.start, report.end, JSON.stringify(report.counts))
    .run();
  return "ok";
}

async function collect(env: Env, source: string, job: () => Promise<string | undefined>) {
  let status: string | undefined;
  try {
    status = await job();
  } catch (e) {
    status = failureCode(e);
  }
  if (!status) return;
  await env.RADAR.prepare("INSERT OR REPLACE INTO health(source,attempted,status) VALUES(?,?,?)")
    .bind(source, Date.now(), status)
    .run();
  if (status !== "ok" && status !== "partial") throw Error(source + " collection failed");
}

// Cron only. No HTTP handler, publishing API, queue binding or video bucket.
const collector = {
  async scheduled(_event: unknown, env: Env) {
    if (!env.INSTAGRAM_TOKEN || !env.SUPERWALL_KEY) throw Error("Missing collector settings");
    const now = Date.now();
    const results = await Promise.allSettled([
      ...trackedAccounts.map((account) =>
        collect(env, account.id === "17841462956655740" ? "instagram" : "instagram-" + account.id, () =>
          instagram(env, now, account),
        ),
      ),
      collect(env, "superwall", () => opens(env, now)),
    ]);
    if (Math.floor(now / minute) % 1440 === 0)
      await env.RADAR.batch([
        env.RADAR.prepare("DELETE FROM frames WHERE minute<?").bind(Math.floor((now - 60 * day) / minute)),
        env.RADAR.prepare("DELETE FROM reports WHERE end<?").bind(now - 38 * day),
        env.RADAR.prepare("DELETE FROM reels WHERE published<?").bind(now - 92 * day),
      ]);
    if (results.some((r) => r.status === "rejected")) throw Error("Check collector health");
  },
};

export default collector;
