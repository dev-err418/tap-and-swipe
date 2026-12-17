import { impact, type Reading, type Result } from "../../lib/versy-content/impact";
import { readReports } from "./reports";
import { trackedAccounts } from "../../lib/versy-content/markets";
import { observations, type Frame, type RadarReel } from "../../lib/versy-content/frames";
import type { D1Database, DurableObjectState, R2Bucket } from "@cloudflare/workers-types";
import { z } from "zod";
import {
  hour,
  minute,
  trackingWindow,
  isTracking,
  activeTrial,
  trialTarget,
  inWindow,
  modeFor,
  nextSlot,
  callsToAction,
  videoStyles,
  type Account,
  type Reel,
  type Source,
  type Studio,
} from "../../lib/versy-content/model";
import * as ig from "./instagram";
import { Invalid, videoUrl, uuid } from "./media";

export type Settings = {
  RADAR?: D1Database;
  VIDEOS: R2Bucket;
  CONTENT_SIGNING_KEY: string;
  CONTENT_ACCOUNTS?: string;
  CONTENT_PUBLISH?: string;
};
const source = z.object({
  id: uuid,
  hook: z.string().trim().min(1).max(200),
  views: z.number().int().nonnegative(),
  notes: z.string().trim().min(1).max(1000),
  observed: z.iso.date(),
  url: z.url().regex(/^https:\/\/(?:www\.)?(?:instagram|tiktok)\.com\//),
});
const creative = z.object({ cta: z.enum(callsToAction), videoStyle: z.enum(videoStyles) });
const tag = creative.extend({ id: uuid }).strict();
const draft = z.object({
  ...creative.partial().shape,
  id: uuid,
  created: z.number().int().positive().optional(),
  source: uuid,
  parent: uuid.optional(),
  title: z.string().trim().min(1).max(100),
  language: z.string().regex(/^[a-z]{2}$/),
  style: z.string().trim().min(1).max(80),
  caption: z.string().trim().min(1).max(2200),
  asset: uuid,
  master: uuid.optional(),
});
const schedule = z.object({ id: uuid, account: z.string(), at: z.number().int().optional() });
const key = z.object({ id: uuid });
const text = (e: unknown) => (e instanceof Invalid ? e.message : ig.message(e));
const shortcode = (url?: string) => url?.match(/\/reels?\/([a-zA-Z0-9_-]+)/)?.[1];
const queued = (r: Reel) => r.state === "queued" || r.state === "processing";
const byTime = (a: Reel, b: Reel) => a.at! - b.at!;
const requireDraft = (r?: Reel) => {
  if (!r || !["draft", "failed"].includes(r.state)) throw new Invalid("Return this Reel to drafts first.");
  return r;
};

export class StudioQueue {
  private db;
  private running?: Promise<void>;
  constructor(
    private state: DurableObjectState,
    private env: Settings,
  ) {
    this.db = state.storage.sql;
    this.db.exec("CREATE TABLE IF NOT EXISTS items (kind TEXT,id TEXT,body TEXT,PRIMARY KEY(kind,id))");
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS observations (id TEXT, time INTEGER, views INTEGER, PRIMARY KEY(id,time))",
    );
  }
  private read<T>(kind: string): T[] {
    return this.db
      .exec<{ body: string }>("SELECT body FROM items WHERE kind=? ORDER BY rowid DESC", kind)
      .toArray()
      .map((row) => JSON.parse(row.body));
  }
  private save<T extends { id: string }>(kind: string, item: T) {
    this.db.exec(
      "INSERT INTO items VALUES (?,?,?) ON CONFLICT(kind,id) DO UPDATE SET body=excluded.body",
      kind,
      item.id,
      JSON.stringify(item),
    );
    return item;
  }
  private reels() {
    return this.read<Reel>("reel");
  }
  private get(id: string) {
    return this.reels().find((r) => r.id === id);
  }
  private connections() {
    return ig.connections(this.env.CONTENT_ACCOUNTS);
  }
  private account(id: string) {
    const c = this.connections().find((a) => a.id === id);
    if (!c) throw new Invalid("Instagram account is disconnected.");
    return c;
  }
  private async refresh(c: ig.Connection) {
    try {
      return this.save("account", await ig.profile(c));
    } catch (e) {
      this.save("account", { ...ig.publicAccount(c), error: ig.message(e) });
      throw e;
    }
  }
  private snapshot(): Studio {
    const cached = this.read<Account>("account");
    const saved = new Map(this.read<{ id: string; result: Result }>("impact").map((x) => [x.id, x.result]));
    return {
      enabled: this.env.CONTENT_PUBLISH === "on",
      sources: this.read<Source>("source"),
      reels: this.reels().map((r) => ({ ...r, finalImpact: saved.get(r.id) })),
      accounts: this.connections().map((c) => ({
        ...cached.find((a) => a.id === c.id),
        ...ig.publicAccount(c),
      })),
    };
  }
  private async action(name: string, input: unknown) {
    if (name === "list") return this.snapshot();
    if (name === "series") {
      // Stream rows in primary-key order. Keep the exact raw samples in SQLite,
      // but send a single span for consecutive unchanged minute counters.
      type Point = { id: string; time: number; views: number; until?: number };
      const runs: Point[] = [];
      const cutoff = Date.now() - hour * 24 * 30;
      for (const { id } of this.reels()) {
        const cursor = this.db.exec<{ time: number; views: number }>(
          "SELECT time,views FROM observations WHERE id=? AND time>=? ORDER BY time",
          id,
          cutoff,
        );
        for (const p of cursor) {
          const last = runs.at(-1);
          if (
            last?.id === id &&
            last.views === p.views &&
            Math.floor((last.until ?? last.time) / minute) + 1 === Math.floor(p.time / minute)
          ) {
            last.until = p.time;
          } else runs.push({ id, ...p });
        }
      }
      return runs;
    }
    if (name === "history")
      return this.db
        .exec("SELECT * FROM observations WHERE time>=? ORDER BY time", Date.now() - hour * 24 * 30)
        .toArray();
    if (name === "sync") {
      await this.sync();
      return this.snapshot();
    }
    if (name === "source") {
      const s = source.parse(input);
      if (s.observed > new Date().toISOString().slice(0, 10))
        throw new Invalid("Observation must be in the past.");
      const old = this.read<Source>("source").find((o) => o.url === s.url || o.id === s.id);
      if (old && old.url !== s.url) throw new Invalid("Source ID already in use.");
      return this.save("source", {
        ...s,
        id: old?.id ?? s.id,
        observed: old?.observed ?? s.observed,
        checked: s.observed,
      });
    }
    if (name === "archive") {
      const {
        readings,
        observed,
        snapshots,
        id: archiveId,
        ...row
      } = z
        .object({
          id: uuid.optional(),
          observed: z.boolean().default(false),
          snapshots: z
            .array(z.tuple([z.number().int().positive(), z.number().int().nonnegative()]))
            .max(750)
            .default([]),
          readings: z
            .array(
              z.object({ ageMinutes: z.number().int().positive(), views: z.number().int().nonnegative() }),
            )
            .max(500)
            .default([]),
          title: z.string().min(1).max(100),
          style: z.string().max(80),
          caption: z.string().max(2200),
          published: z.number().int().positive(),
          sampled: z.number().int().positive(),
          views: z.number().int().nonnegative(),
          permalink: z
            .string()
            .regex(/^https:\/\/www\.instagram\.com\/[a-z0-9._]+\/reel\/[a-zA-Z0-9_-]+\/?$/),
        })
        .parse(input);
      const owner = trackedAccounts.find((a) => a.handle === new URL(row.permalink).pathname.split("/")[1]);
      if (!owner) throw new Invalid("Unregistered Instagram handle.");
      if (row.published > row.sampled || row.sampled > Date.now())
        throw new Invalid("Invalid archive dates.");
      const old = this.reels().find((r) => shortcode(r.permalink) === shortcode(row.permalink));
      if (
        old &&
        (old.handle !== owner.handle || old.country !== owner.country || old.language !== owner.language)
      )
        throw new Invalid("Archive market mismatch.");
      if (old?.media) return old;
      if (readings.some((p) => row.published + p.ageMinutes * 60000 > row.sampled))
        throw new Invalid("Invalid view timestamps.");
      if (!old && archiveId && this.get(archiveId)) throw new Invalid("Archive ID already in use.");
      const id = old?.id ?? archiveId ?? crypto.randomUUID();
      for (const p of readings)
        this.db.exec(
          "INSERT OR IGNORE INTO observations VALUES(?,?,?)",
          id,
          row.published + p.ageMinutes * 60000,
          p.views,
        );
      if (snapshots.some(([t]) => t < row.published || t > row.sampled) || (snapshots.length && !observed))
        throw new Invalid("Invalid captured minute.");
      // Local and Cloudflare collectors may overlap during a handover.
      // Keep exactly one observed counter per minute for the conversion model.
      for (const [t, n] of snapshots) {
        const from = Math.floor(t / minute) * minute;
        this.db.exec(
          "INSERT OR IGNORE INTO observations SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM observations WHERE id=? AND time>=? AND time<?)",
          id,
          t,
          n,
          id,
          from,
          from + minute,
        );
      }
      if (observed && !snapshots.length)
        this.db.exec("INSERT OR IGNORE INTO observations VALUES(?,?,?)", id, row.sampled, row.views);
      if (old && (old.sampled ?? 0) >= row.sampled) return old;
      if (old && observed) return this.save<Reel>("reel", { ...old, views: row.views, sampled: row.sampled });
      return this.save<Reel>("reel", {
        ...row,
        id,
        cta: old?.cta,
        videoStyle: old?.videoStyle,
        source: "",
        asset: "",
        created: row.published,
        state: "published",
        language: owner.language,
        country: owner.country,
        handle: owner.handle,
      });
    }
    if (name === "tag") {
      const { id, cta, videoStyle } = tag.parse(input);
      const reel = this.get(id);
      if (!reel || !["published", "draft"].includes(reel.state))
        throw new Invalid("Choose a published Reel or draft.");
      return this.save<Reel>("reel", { ...reel, cta, videoStyle });
    }
    if (name === "draft") {
      const d = draft.parse(input);
      if (d.created && d.created > Date.now()) throw new Invalid("Creation date is in the future.");
      for (const asset of [d.asset, d.master])
        if (asset && !(await this.env.VIDEOS.head("reels/" + asset + ".mp4")))
          throw new Invalid("Finish uploading this video first.");
      if (!this.read<Source>("source").some((s) => s.id === d.source))
        throw new Invalid("Select a reference.");
      if (d.parent && (d.parent === d.id || this.get(d.parent)?.source !== d.source))
        throw new Invalid("Check the original version.");
      const old = this.get(d.id);
      if (old) {
        requireDraft(old);
        if (old.asset !== d.asset || old.source !== d.source || old.parent !== d.parent)
          throw new Invalid("Use a new version for a different file or reference.");
      }
      return this.save<Reel>("reel", {
        ...d,
        cta: d.cta ?? old?.cta,
        videoStyle: d.videoStyle ?? old?.videoStyle,
        state: "draft",
        created: d.created ?? old?.created ?? Date.now(),
      });
    }
    if (name === "schedule" || name === "preview") {
      const args = schedule.parse(input);
      if (name === "schedule" && !args.at) throw new Invalid("Choose a specific publishing slot.");
      const c = this.account(args.account);
      const a = await this.refresh(c);
      const r = requireDraft(this.get(args.id));
      if (a.language !== r.language) throw new Invalid("The account language does not match.");
      const now = Date.now();
      if (args.at !== undefined && (args.at < now || args.at > now + 366 * 24 * hour))
        throw new Invalid("Choose a future time within a year.");
      const reels = this.reels();
      if (
        reels.some((o) => o.id !== r.id && o.asset === r.asset && o.account === a.id && o.state !== "failed")
      )
        throw new Invalid("Already scheduled or posted on this account.");
      const at = nextSlot(a, reels, args.at ?? now + 60000);
      if (name === "preview") return { at, mode: modeFor(a.followers), account: a.handle };
      if (this.env.CONTENT_PUBLISH !== "on") throw new Invalid("Publishing is disabled.");
      if (args.at !== undefined && args.at !== at)
        throw new Invalid("That slot is unavailable. Check the next opening.");
      return this.save<Reel>("reel", {
        ...r,
        state: "queued",
        reservation: crypto.randomUUID(),
        at,
        handle: a.handle,
        account: a.id,
        country: a.country,
        mode: modeFor(a.followers),
        error: undefined,
      });
    }
    const r = this.get(key.parse(input).id);
    if (!r) throw new Invalid("Reel not found.");
    if (name === "cancel" && (queued(r) || r.state === "failed")) {
      return this.save<Reel>("reel", {
        ...r,
        state: "draft",
        handle: undefined,
        account: undefined,
        at: undefined,
        mode: undefined,
        started: undefined,
        container: undefined,
        error: undefined,
      });
    }
    if (
      name === "confirm-trial" &&
      r.state === "published" &&
      !r.mode &&
      r.media &&
      r.account &&
      r.published &&
      Date.now() - r.published < 24 * hour
    ) {
      this.account(r.account);
      return this.save<Reel>("reel", { ...r, mode: "trial", attempted: undefined });
    }
    if (name === "shared" && r.state === "published" && r.mode === "trial") {
      const { at } = z.object({ at: z.number().int() }).parse(input);
      if (at < r.published! || at > Date.now()) throw new Invalid("Check public sharing time.");
      if (r.shared && r.shared !== at) throw new Invalid("Sharing time already recorded.");
      return this.save("reel", {
        ...r,
        shared: at,
        qualified: r.qualified && r.qualified.at <= at ? r.qualified : undefined,
      });
    }
    if (name === "resolve" && r.state === "review") {
      if (!z.object({ media: z.string().optional() }).parse(input).media) {
        const status = await ig.status(this.account(r.account!), r.container!);
        if (this.get(r.id)?.state !== "review" || !["EXPIRED", "ERROR"].includes(status))
          throw new Invalid("No definitive failure. Verify Instagram.");
        return this.save<Reel>("reel", { ...r, state: "failed", error: "Instagram confirmed " + status });
      }
      const { media } = z.object({ media: z.string().regex(/^\d+$/) }).parse(input);
      const p = (await ig.recent(this.account(r.account!))).find((p) => p.id === media);
      if (
        !p ||
        this.get(r.id)?.state !== "review" ||
        Date.parse(p.timestamp) < r.started! - 60000 ||
        p.caption !== r.caption
      )
        throw new Invalid("No matching post on that account.");
      const imported = this.reels().find((other) => other.media === media);
      if (imported?.asset) throw new Invalid("Already linked.");
      if (imported) {
        this.db.exec("UPDATE observations SET id=? WHERE id=?", r.id, imported.id);
        this.db.exec("DELETE FROM items WHERE kind='reel' AND id=?", imported.id);
      }
      return this.save<Reel>("reel", {
        ...r,
        media,
        state: "published",
        published: Date.parse(p.timestamp),
        permalink: p.permalink,
        error: undefined,
      });
    }
    throw new Invalid("This action is unavailable in the current state.");
  }
  private async step(r: Reel) {
    // All awaits before the irreversible call are cancellable. Re-read the version
    // after each external operation. A single cron tick runs per object.
    const active = () => {
      const current = this.get(r.id);
      return (
        current?.state === r.state &&
        current.reservation === r.reservation &&
        current.at === r.at &&
        current.container === r.container
      );
    };
    try {
      const c = this.account(r.account!);
      if (c.language !== r.language || c.country !== r.country)
        throw new Invalid("Market changed. Review the destination.");
      if (this.reels().some((o) => o.account === c.id && ["review", "publishing"].includes(o.state))) return;
      const a = await this.refresh(c);
      if (!active()) return;
      const mode = modeFor(a.followers);
      const lastTrial = Math.max(
        0,
        ...this.reels()
          .filter((o) => o.account === c.id && o.state === "published" && o.mode !== "direct")
          .map((o) => o.published!),
      );
      let earliest = mode === "trial" ? lastTrial + 3 * hour : 0;
      const defer = () =>
        this.save<Reel>("reel", {
          ...r,
          mode,
          state: "queued",
          container: undefined,
          started: undefined,
          at: nextSlot(a, this.reels(), Math.max(Date.now() + 60000, earliest), r.id),
        });
      if (Date.now() < earliest || !inWindow(Date.now(), a.zone)) {
        defer();
        return;
      }
      if (!r.container || mode !== r.mode) {
        const url = await videoUrl(this.env, r.asset);
        if (!active()) return;
        const container = await ig.createContainer(c, { ...r, mode }, url);
        if (active())
          this.save<Reel>("reel", { ...r, state: "processing", mode, container, started: Date.now() });
        return;
      }
      const result = await ig.status(c, r.container);
      if (!active()) return;
      if (result === "IN_PROGRESS" && Date.now() - r.started! < 30 * 60000) return;
      if (result === "PUBLISHED") {
        this.save<Reel>("reel", {
          ...r,
          state: "review",
          error: "Container already published. Check Instagram.",
        });
        return;
      }
      if (result !== "FINISHED") throw new Invalid("Instagram processing stopped · " + result);
      if (mode === "trial") {
        // The media edge may include manual posts with unknown trial status.
        // Conservatively reserve three hours after any unclassified recent Reel.
        const recent = await ig.recent(c);
        if (!active()) return;
        const direct = new Set(
          this.reels()
            .filter((o) => o.mode === "direct")
            .map((o) => o.media),
        );
        for (const p of recent)
          if (!direct.has(p.id)) earliest = Math.max(earliest, Date.parse(p.timestamp) + 3 * hour);
      }
      if (!inWindow(Date.now(), a.zone) || Date.now() < earliest) {
        defer();
        return;
      }
      this.save<Reel>("reel", { ...r, state: "publishing" });
      // Flush the intent before issuing media_publish. Never resend an ambiguous request.
      await this.state.storage.sync();
      if (!inWindow(Date.now(), a.zone)) {
        defer();
        return;
      }
      const media = await ig.publish(c, r.container);
      this.save<Reel>("reel", { ...r, state: "published", media, published: Date.now() });
    } catch (e) {
      if (this.get(r.id)?.state === "publishing")
        this.save<Reel>("reel", { ...r, state: "review", error: text(e) + " · verify before retrying" });
      else if (active()) this.save<Reel>("reel", { ...r, state: "failed", error: text(e) });
    }
  }
  private async sync(sample = false) {
    const batch = new Map<string, number>();
    for (const c of this.connections()) {
      try {
        const account = sample && new Date().getUTCMinutes() !== 0 ? null : await this.refresh(c);
        const posts = sample ? await ig.counters(c, Date.now() - trackingWindow) : await ig.recent(c);
        for (const p of posts) {
          if ("views" in p && typeof p.views === "number") batch.set(p.id, p.views);
          const old = this.reels().find(
            (r) =>
              r.media === p.id ||
              (r.handle === c.handle &&
                shortcode(p.permalink) &&
                shortcode(r.permalink) === shortcode(p.permalink)),
          );
          if (old) {
            if (!old.permalink || !old.media)
              this.save("reel", {
                ...old,
                media: p.id,
                handle: c.handle,
                account: c.id,
                permalink: p.permalink,
              });
          } else if (!this.reels().some((r) => r.account === c.id && r.state === "publishing")) {
            this.save<Reel>("reel", {
              id: crypto.randomUUID(),
              source: "",
              asset: "",
              title: p.caption?.split("\n")[0].slice(0, 90) || "Instagram Reel",
              style: "Instagram",
              language: c.language,
              caption: p.caption ?? "",
              state: "published",
              created: Date.parse(p.timestamp),
              account: c.id,
              handle: c.handle,
              country: c.country,
              published: Date.parse(p.timestamp),
              media: p.id,
              permalink: p.permalink,
            });
          }
        }
        if (account) this.save("account", account);
      } catch (e) {
        this.save("account", { ...ig.publicAccount(c), error: text(e) });
      }
    }
    return batch;
  }
  private async sample(batch: Map<string, number>) {
    const now = Date.now();
    const due = this.reels()
      .filter((r) => {
        if (!r.media || !r.published || !isTracking(r.published, now)) return false;
        return Math.floor((r.attempted ?? 0) / minute) < Math.floor(now / minute);
      })
      .sort((a, b) => (a.attempted ?? 0) - (b.attempted ?? 0));
    // The expanded media response covers all pages. Bound extra calls for
    // individual trial IDs absent from that list.
    let remaining = 30;
    for (const r of due) {
      try {
        const measured = batch.get(r.media!);
        if (measured === undefined && remaining-- <= 0) continue;
        const views = measured ?? (await ig.insights(this.account(r.account!), r.media!));
        const current = this.get(r.id);
        if (!current) continue;
        const sampled = Date.now();
        if (!isTracking(r.published!, sampled)) continue;
        this.db.exec("INSERT OR REPLACE INTO observations VALUES(?,?,?)", r.id, sampled, views);
        // Qualification never implies Instagram actually changed distribution.
        const qualified =
          current.qualified ??
          (activeTrial(current, sampled) && views >= trialTarget ? { at: sampled, views } : undefined);
        this.save("reel", { ...current, views, sampled, qualified, attempted: now, metricError: undefined });
      } catch (e) {
        const current = this.get(r.id);
        if (current) this.save("reel", { ...current, attempted: now, metricError: text(e) });
      }
    }
  }
  private async importRadar(radar: D1Database) {
    // The collector is the only service with an Instagram credential. Replay
    // missed minutes in bounded batches, checkpointing only after every Reel.
    const cursor = this.read<{ id: string; minute: number }>("radar")[0]?.minute ?? 0;
    const { results: frames } = await radar
      .prepare("SELECT minute,sampled,counters FROM frames WHERE minute>? ORDER BY minute LIMIT 120")
      .bind(cursor)
      .all<Frame>();
    if (!frames.length) return;
    const { results: reels } = await radar
      .prepare("SELECT id,code,published,title,account FROM reels")
      .all<RadarReel>();
    for (const row of observations(reels, frames)) await this.action("archive", row);
    this.save("radar", { id: "accounts", minute: frames.at(-1)!.minute });
  }

  // Keep the 14-day aggregate after raw minutes expire. Allow a day for
  // delayed attribution without extending collection on Instagram.
  private async settle(radar: D1Database) {
    const { reels } = this.snapshot();
    const pending = reels.filter(
      (r) =>
        r.published &&
        !r.finalImpact &&
        Date.now() - r.published >= trackingWindow + 24 * hour &&
        Date.now() - r.published < 30 * 24 * hour,
    );
    if (!pending.length) return;
    const report = await readReports(radar);
    if (!report) return;
    const history = (await this.action("series", {})) as Reading[];
    const scores = impact(reels, history, report);
    for (const r of pending) {
      const result = scores.get(r.id);
      if (result?.minutes && report.end >= r.published! + trackingWindow + 24 * hour)
        this.save("impact", { id: r.id, result });
    }
  }

  private async tick() {
    if (this.env.RADAR) await this.importRadar(this.env.RADAR);
    if (this.env.CONTENT_PUBLISH === "on") {
      const seen = new Set<string>();
      for (const r of this.reels().sort(byTime)) {
        if (r.state === "publishing")
          this.save<Reel>("reel", {
            ...r,
            state: "review",
            error: "Interrupted during publish. Check Instagram.",
          });
        if (!queued(r) || r.at! > Date.now() || seen.has(r.account!)) continue;
        seen.add(r.account!);
        await this.step(r);
      }
    }
    const minute = new Date().getUTCMinutes();
    if (minute === 0) {
      if (this.env.RADAR) await this.settle(this.env.RADAR);
      this.db.exec("DELETE FROM observations WHERE time<?", Date.now() - hour * 24 * 60);
    }
    if (this.connections().length) await this.sample(await this.sync(true));
  }
  async fetch(req: Request) {
    const name = new URL(req.url).pathname.slice(1);
    try {
      if (name === "tick") {
        this.running ??= this.tick().finally(() => {
          this.running = undefined;
        });
        await this.running;
        return new Response(null, { status: 204 });
      }
      return Response.json(await this.action(name, req.method === "GET" ? {} : await req.json()));
    } catch (e) {
      if (e instanceof Invalid || e instanceof ig.GraphError)
        return Response.json({ error: e.message }, { status: 409 });
      if (e instanceof z.ZodError || e instanceof SyntaxError)
        return Response.json({ error: "Check the submitted fields and account settings." }, { status: 400 });
      return Response.json({ error: "Studio unavailable" }, { status: 503 });
    }
  }
}
