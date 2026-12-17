import { execFileSync } from "node:child_process";
import { readFileSync, openAsBlob } from "node:fs";
import { readFile } from "node:fs/promises";
import { uploadFile } from "../lib/versy-content/upload";
import {
  hour,
  minute,
  trackingWindow,
  readyToShare,
  type Reel,
  type Studio,
} from "../lib/versy-content/model";
import {
  assignedId,
  connections,
  counters,
  profile,
  recent,
  insights,
} from "../cloudflare/versy-content/instagram";
import { conversion, impact, type Reading, type Installs } from "../lib/versy-content/impact";

const [command, arg, account, time] = process.argv.slice(2);
const local = process.env.VERSY_CONTENT_LIVE !== "1";
const base = (local ? "http://127.0.0.1:8787" : "https://analytics.versyapp.com") + "/api/content/";
function token() {
  if (local) return readFileSync("cloudflare/versy-content/.wrangler/local-agent", "utf8").trim();
  if (process.env.VERSY_CONTENT_TOKEN) return process.env.VERSY_CONTENT_TOKEN;

  return execFileSync("security", ["find-generic-password", "-s", "versy-content", "-a", "codex", "-w"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}
async function send(path: string, body?: unknown) {
  const response = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token(),
      "Content-Type": body instanceof Blob ? "video/mp4" : "application/json",
    },
    body: body instanceof Blob ? body : JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw Error(data?.error ?? "Studio HTTP " + response.status);
  return data;
}
function probe(path: string) {
  const { streams, format } = JSON.parse(
    execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", path], {
      encoding: "utf8",
    }),
  );
  const v = streams.find((s: { codec_type: string }) => s.codec_type === "video"),
    a = streams.find((s: { codec_type: string }) => s.codec_type === "audio");
  const [n, d] = v?.avg_frame_rate?.split("/").map(Number) ?? [];
  if (
    !v ||
    !a ||
    v.width !== 1080 ||
    v.height !== 1920 ||
    !["h264", "hevc"].includes(v.codec_name) ||
    a.codec_name !== "aac" ||
    Number(a.sample_rate) !== 48000 ||
    !(n / d >= 23 && n / d <= 60) ||
    !(format.duration >= 3 && format.duration <= 900) ||
    Number(v.bit_rate) > 25000000
  )
    throw Error("Check the 1080 × 1920 Instagram export. See docs/versy-content.md.");
}
async function run() {
  if (command === "pull" || command === "mirror") {
    if (!local || arg) throw Error("Mirror only runs locally without arguments.");
    return (await import("./versy-radar")).mirror(send, command === "mirror");
  }
  if (command === "verify-account" || command === "refresh" || command === "watch") {
    if (command !== "verify-account" && (!local || arg))
      throw Error("Run the collector locally without arguments for @versy.bible.app.");
    if (arg && !/^\d+$/.test(arg)) throw Error("Supply the Instagram professional account ID.");
    const credential =
      process.env.VERSY_INSTAGRAM_TOKEN ||
      execFileSync("security", ["find-generic-password", "-s", "versy-instagram-fr", "-a", "codex", "-w"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    const [connection] = connections(
      JSON.stringify([
        {
          id: arg ?? (await assignedId(credential, "versy.bible.app")),
          handle: "versy.bible.app",
          country: "FR",
          language: "fr",
          zone: "Europe/Paris",
          token: credential,
        },
      ]),
    );
    const identity = await profile(connection);
    if (command !== "verify-account") {
      const collect = async (windowMs: number) => {
        const studio: Studio = await send("list");
        if (studio.enabled || studio.accounts.length) throw Error("Use sync for a connected Worker.");
        const last24h = [];
        const skipped = [];
        let refreshed = 0;
        const posts = await counters(connection, Date.now() - windowMs);
        const sampled = Date.now();
        for (const post of posts) {
          const published = Date.parse(post.timestamp);
          if (published < Date.now() - 30 * 24 * hour) continue;
          const code = new URL(post.permalink).pathname.match(/\/reels?\/([a-zA-Z0-9_-]+)\/?$/)?.[1];
          if (!code) throw Error("Unexpected Instagram Reel URL.");
          let views: number;
          try {
            views = post.views ?? (await insights(connection, post.id));
          } catch {
            skipped.push(post.permalink);
            continue;
          }

          const permalink = "https://www.instagram.com/versy.bible.app/reel/" + code + "/";
          await send("archive", {
            title: post.caption?.split("\n")[0].slice(0, 90) || "Instagram Reel",
            style: "Instagram",
            caption: post.caption ?? "",
            permalink,
            published,
            sampled,
            views,
            observed: true,
          });
          refreshed++;
          if (sampled - published < 24 * hour)
            last24h.push({
              permalink,
              published: post.timestamp,
              views,
              sharedToFeed: post.is_shared_to_feed ?? null,
            });
        }
        return { ...identity, sampled, refreshed, last24h, skipped };
      };
      if (command === "refresh") {
        const result = await collect(30 * 24 * hour);
        if (result.skipped.length) process.exitCode = 1;
        return result;
      }
      if (!process.env.SUPERWALL_VERSY_API_KEY) process.loadEnvFile?.(".env.local");
      const { readInstalls } = await import("../lib/versy-content/installs");
      let lastReport = -Infinity;
      let failures = 0;
      let previousHour = -1;
      for (;;) {
        if (Date.now() - lastReport >= 15 * minute) {
          lastReport = Date.now();
          void readInstalls()
            .then((report) => console.log("First opens through", new Date(report.end).toISOString()))
            .catch(() => console.error("Superwall minute report unavailable"));
        }
        try {
          const bucket = Math.floor(Date.now() / hour);
          const result = await collect(bucket === previousHour ? trackingWindow : 30 * 24 * hour);
          previousHour = bucket;
          failures = 0;
          console.log(
            new Date(result.sampled).toISOString(),
            "Reels",
            result.refreshed,
            "skipped",
            result.skipped.length,
          );
        } catch (e) {
          failures++;
          console.error(
            "Collector paused",
            e instanceof Error && e.name === "GraphError"
              ? e.message
              : "check Instagram and the local studio",
          );
        }
        const wait = failures ? Math.min(60, 2 ** failures) * minute : minute - (Date.now() % minute) + 2000;
        await new Promise((resolve) => setTimeout(resolve, wait));
      }
    }
    const posts = await recent(connection);
    const last = posts[0];
    const views = last ? await insights(connection, last.id) : null;
    return { ...identity, recent: posts.length, latestReel: last?.permalink, views, verified: "read only" };
  }
  if (command === "list" || command === "history") return send(command);
  if (command === "promotions") {
    const data: Studio = await send("list");
    const now = Date.now();
    return {
      connected: data.accounts.length,
      pending: data.reels
        .filter((r) => readyToShare(r, now))
        .map((r) => ({
          id: r.id,
          handle: r.handle,
          title: r.title,
          media: r.media,
          permalink: r.permalink,
          qualified: r.qualified,
          views: r.views,
          checked: r.sampled,
          error: r.metricError,
          deadline: new Date(r.published! + 86400000).toISOString(),
        })),
    };
  }
  if (command === "confirm-trial") return send("confirm-trial", { id: arg });
  if (command === "sync") return send("sync", {});
  if (command === "impact") {
    if (local && !process.env.SUPERWALL_VERSY_API_KEY) process.loadEnvFile?.(".env.local");
    const { readInstalls } = await import("../lib/versy-content/installs");
    const [studio, history, installs] = await Promise.all([
      send("list") as Promise<Studio>,
      send("series") as Promise<Reading[]>,
      local ? readInstalls() : (send("installs") as Promise<Installs>),
    ]);
    return {
      start: installs.start,
      end: installs.end,
      contextOnly: true,
      results: Array.from(impact(studio.reels, history, installs), ([id, r]) => ({
        id,
        ...r,
        title: studio.reels.find((reel) => reel.id === id)?.title,
        estimate: conversion(r) ?? null,
      })),
    };
  }
  if (command === "check") {
    probe(arg);
    return { ready: true };
  }
  if (command === "archive") {
    const rows = JSON.parse(await readFile(arg, "utf8"));
    for (const row of rows) await send("archive", row);
    return { checked: rows.length };
  }
  if (command === "source" || command === "draft") {
    const { file, masterFile, ...input } = JSON.parse(await readFile(arg, "utf8"));
    input.id ??= crypto.randomUUID();
    if (command === "draft" && file) {
      probe(file);
      input.asset = await uploadFile(send, await openAsBlob(file));
      if (masterFile) input.master = await uploadFile(send, await openAsBlob(masterFile));
    }
    return send(command, input);
  }
  if (command === "cancel") return send(command, { id: arg });
  if (command === "resolve") return send(command, { id: arg, media: account });
  if (command === "shared") return send(command, { id: arg, at: instant(account) });
  if (command === "preview" || command === "schedule") {
    const at = time ? instant(time) : undefined;
    if (!account || (command === "schedule" && !time))
      throw Error("Supply Reel ID, Instagram ID and an explicit ISO timestamp to schedule.");
    const r: Reel = await send(command, { id: arg, account, at });
    return { ...r, utc: new Date(r.at!).toISOString() };
  }
  return "studio list | verify-account [id] | refresh | watch | pull | mirror | sync | promotions | confirm-trial reel | source file.json | archive reels.json | draft file.json | check file.mp4 | preview reel account [ISO] | schedule reel account ISO | cancel reel | shared reel ISO | resolve reel media | history | impact";
}
function instant(t: string) {
  if (!/(Z|[+-]\d\d:\d\d)$/.test(t) || !Number.isFinite(Date.parse(t)))
    throw Error("Include the ISO date, time and time zone.");
  return Date.parse(t);
}
run()
  .then((data) => console.log(JSON.stringify(data, null, 2)))
  .catch((e) => {
    console.error(e.name === "ZodError" ? "Invalid settings." : e.message);
    process.exitCode = 1;
  });
