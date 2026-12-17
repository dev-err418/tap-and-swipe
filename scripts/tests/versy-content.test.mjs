import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const {
  readyToShare,
  hour,
  inWindow,
  localInstant,
  modeFor,
  nextSlot,
} = require("../../lib/versy-content/model.ts");
const { entries, activity } = require("../../lib/versy-content/activity.ts");
const { impact, conversion, minuteDeltas } = require("../../lib/versy-content/impact.ts");
const { StudioQueue } = require("../../cloudflare/versy-content/queue.ts");
const worker = require("../../cloudflare/versy-content/worker.ts").default;
const gateway = require("../../cloudflare/versy-pulse/proxy.ts").default;
const { videoUrl, serve } = require("../../cloudflare/versy-content/media.ts");

const account = {
  id: "555",
  handle: "versy.bible.app",
  language: "fr",
  country: "FR",
  zone: "Europe/Paris",
  token: "fixture-secret",
  followers: 201,
};
const now = Date.parse("2026-12-17T10:13Z");
const base = "https://analytics.versyapp.com/api/content/";
const source = {
  id: crypto.randomUUID(),
  hook: "Prayer",
  observed: "2026-12-03",
  views: 1500,
  notes: "Example",
  url: "https://www.tiktok.com/@clementblo/video/1",
};
const draft = {
  id: crypto.randomUUID(),
  title: "Prière",
  style: "Classic",
  source: source.id,
  language: "fr",
  asset: crypto.randomUUID(),
  caption: "Une question ?",
};
function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const sql = {
    exec(query, ...args) {
      const rows = db.prepare(query).all(...args);
      return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  const env = {
    CONTENT_SIGNING_KEY: "a".repeat(32),
    CONTENT_ACCOUNTS: JSON.stringify([account]),
    CONTENT_PUBLISH: "on",
    VIDEOS: { head: async () => ({ size: 12 }) },
  };
  const queue = new StudioQueue({ storage: { sql, sync: async () => {} } }, env);
  const api = async (name, body) => {
    const response = await queue.fetch(
      new Request("https://queue/" + name, body ? { method: "POST", body: JSON.stringify(body) } : {}),
    );
    if (response.status === 204) return;
    const value = await response.json();
    if (!response.ok) throw Error(value.error);
    return value;
  };
  const ctx = {
    api,
    env,
    clock: now,
    followers: 201,
    attempts: 0,
    forms: [],
    posts: [],
    status: "FINISHED",
    tick: () => api("tick"),
    read: async () => (await api("list")).reels.find((r) => r.id === draft.id),
  };
  t.mock.method(Date, "now", () => ctx.clock);
  t.mock.method(Date.prototype, "getUTCMinutes", () => new Date(ctx.clock).getMinutes());
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(new URL(url).origin, "https://graph.facebook.com");
    assert.equal(init.headers.Authorization, "Bearer " + account.token);
    if (url.includes("/assigned_instagram_accounts"))
      return Response.json({ data: [{ id: account.id, username: account.handle }] });
    if (url.includes("/media_publish")) {
      ctx.attempts++;
      if (ctx.timeout) throw Error("timeout");
      return Response.json({ id: "678" });
    }
    if (url.endsWith("/media")) {
      ctx.forms.push(Object.fromEntries(init.body));
      return Response.json(ctx.reject ? { error: { code: 10 } } : { id: "999" });
    }
    if (url.includes("/media?")) return Response.json({ data: ctx.posts });
    if (url.includes("/999?")) return Response.json({ status_code: ctx.status });
    if (url.includes("/insights?"))
      return Response.json({ data: [{ name: "views", values: [{ value: ctx.views ?? 1000 }] }] });
    return Response.json({ id: account.id, username: account.handle, followers_count: ctx.followers });
  });
  return ctx;
}
async function setup(t, followers = 201) {
  const f = fixture(t);
  f.followers = followers;
  await f.api("source", source);
  await f.api("draft", draft);
  f.slot = { id: draft.id, account: account.id, at: now + 60000 };
  await f.api("schedule", f.slot);
  f.clock = f.slot.at;
  return f;
}
test("market clocks, DST, exact threshold and per-account spacing", () => {
  assert.equal(modeFor(200), "direct");
  assert.equal(modeFor(201), "trial");
  const z = account.zone;
  assert.equal(inWindow(Date.parse("2026-03-29T05:00Z"), z), true);
  assert.equal(inWindow(Date.parse("2026-12-21T21:00Z"), z), false);
  assert.throws(() => localInstant("2026-03-29T02:30", z));
  const evening = Date.parse("2026-03-28T21:00Z");
  assert.equal(nextSlot(account, [], evening), Date.parse("2026-03-29T05:00Z"));
  const r = { account: account.id, id: "other", state: "published", mode: "trial", published: now };
  assert.equal(nextSlot(account, [r], now + hour), now + 3 * hour);
  assert.equal(nextSlot({ ...account, id: "other" }, [r], now + hour), now + hour);
  assert.equal(nextSlot({ ...account, followers: 200 }, [r], now + hour), now + hour);
});
test("language, duplicate, time, publish toggle and cancellation checks", async (t) => {
  const f = await setup(t);
  await assert.rejects(f.api("schedule", f.slot), /drafts/);
  const other = { ...draft, id: crypto.randomUUID(), language: "de", asset: crypto.randomUUID() };
  await f.api("draft", other);
  const slot = { ...f.slot, id: other.id, at: f.clock + hour };
  await assert.rejects(f.api("schedule", slot), /language/);
  await f.api("draft", { ...other, language: "fr" });
  await assert.rejects(f.api("schedule", slot), /unavailable/);
  assert.equal((await f.api("preview", slot)).at, f.clock + 3 * hour);
  await f.tick();
  await f.api("cancel", { id: draft.id });
  await f.tick();
  assert.equal(f.attempts, 0);
  f.env.CONTENT_PUBLISH = "off";
  await assert.rejects(f.api("schedule", slot), /disabled/);
  assert.ok(!JSON.stringify(await f.api("list")).includes(account.token));
});
test("rechecks follower threshold and commits one manual trial across overlapping ticks", async (t) => {
  const f = await setup(t, 200);
  await f.tick();
  assert.equal(f.forms[0].trial_params, undefined);
  assert.equal(f.forms[0].share_to_feed, "true");
  f.followers = 201;
  await f.tick();
  assert.deepEqual(JSON.parse(f.forms[1].trial_params), { graduation_strategy: "MANUAL" });
  assert.equal(f.attempts, 0);
  await Promise.all([f.tick(), f.tick(), f.tick()]);
  assert.equal(f.attempts, 1);
  assert.equal((await f.read()).state, "published");
  f.clock = Date.parse("2026-12-17T11:00Z");

  await f.tick();
  assert.equal((await f.api("history"))[0].views, 1000);
});
test("at 200 a direct Reel publishes", async (t) => {
  const f = await setup(t, 200);
  await f.tick();
  await f.tick();
  assert.equal((await f.read()).mode, "direct");
  assert.equal(f.attempts, 1);
});
test("trial rejection never becomes a direct post", async (t) => {
  const f = await setup(t);
  f.reject = true;
  await f.tick();
  await f.tick();
  assert.equal(f.attempts, 0);
  assert.equal((await f.read()).state, "failed");
});
test("an ambiguous publish locks the account until verified", async (t) => {
  const f = await setup(t);
  f.timeout = true;
  await f.tick();
  await f.tick();
  await f.tick();
  assert.equal((await f.read()).state, "review");
  assert.equal(f.attempts, 1);
  await assert.rejects(f.api("cancel", draft));
  await assert.rejects(f.api("resolve", { id: draft.id }), /definitive/);
  f.status = "EXPIRED";
  await f.api("resolve", { id: draft.id });
  assert.equal((await f.read()).state, "failed");
});
test("a manual Reel detected at publish defers a trial", async (t) => {
  const f = await setup(t);
  f.posts = [
    {
      id: "444",
      timestamp: new Date(now - hour).toISOString(),
      media_product_type: "REELS",
      permalink: "https://www.instagram.com/reel/abcd/",
    },
  ];
  await f.tick();
  await f.tick();
  assert.equal((await f.read()).at, now + 2 * hour);
  assert.equal(f.attempts, 0);
});
test("a container finishing after close rolls to 7am", async (t) => {
  const f = await setup(t);
  await f.tick();
  f.clock = Date.parse("2026-12-17T21:00Z");
  await f.tick();
  assert.equal((await f.read()).at, Date.parse("2026-12-18T06:00Z"));
  assert.equal(f.attempts, 0);
});
test("no browser mutations, forged headers or unsigned downloads", async () => {
  const req = new Request(base + "schedule", {
    method: "POST",
    headers: {
      "x-studio-owner": "1",
      cookie: "__Host-pulse-session=fake",
      origin: "https://analytics.versyapp.com",
    },
  });
  assert.equal((await gateway.fetch(req, { PULSE_KEY: "test" })).status, 403);
  assert.equal((await worker.fetch(req, {})).status, 401);
  assert.equal((await worker.fetch(new Request(base + "list"), {})).status, 401);
  const env = { CONTENT_SIGNING_KEY: "x".repeat(32), VIDEOS: { head: async () => ({ size: 20 }) } };
  const url = await videoUrl(env, draft.asset);
  const head = new Request(url, { method: "HEAD", headers: { Range: "bytes=2-8" } });
  const response = await serve(head, env, draft.asset, true);
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-length"), "7");
  assert.equal((await serve(head, env, crypto.randomUUID(), true)).status, 403);
  assert.equal(
    (await serve(new Request(base + "pull/" + draft.asset + ".mp4"), env, draft.asset, true)).status,
    403,
  );
});
test("dates count scheduled posts, variants and publications separately", () => {
  const items = entries({
    sources: [source],
    reels: [
      { ...draft, created: now, published: now + 24 * hour },
      { ...draft, id: "child", created: now, parent: draft.id },
      { ...draft, id: "slot", state: "queued", at: now, created: now - hour },
    ],
  });
  for (const s of ["Sourcing", "Scheduled", "Iteration", "Published"])
    assert.equal(activity(items, s, "2026-12-01", "2026-12-18", "Week").total, 1);
  assert.equal(activity(items, "Published", "2026-12-17", "2026-12-17", "Day").total, 0);
});
const minute = 60000;
test("minute allocation shares one first open across concurrent videos and subtracts the background", () => {
  const start = 10 * 24 * hour,
    posted = start + 4 * 24 * hour;
  const reels = ["A", "B"].map((id) => ({ id, language: "fr", country: "FR", published: posted }));
  const history = reels.map(({ id }) => ({
    id,
    time: posted,
    views: id === "A" ? 700 : 300,
    until: posted + 59 * minute,
  }));
  const report = {
    start,
    end: posted + 90 * minute,
    coverage: [[start, posted + 90 * minute]],
    counts: [
      { country: "FR", platform: "ios", stamp: posted / 1000 + 60, installs: 2, unknown: 1 },
      { country: "FR", platform: "android", stamp: posted / 1000 + 120, installs: 1, unknown: 0 },
      { country: "FR", platform: "ios", stamp: (posted - 24 * hour) / 1000, installs: 4, unknown: 0 },
      { country: "DE", platform: "ios", stamp: posted / 1000, installs: 35, unknown: 35 },
      { country: "FR", platform: "ios", stamp: posted / 1000 + 1800, installs: 9, unknown: 0 },
    ],
  };
  const results = impact(reels, history, report);
  const a = results.get("A"),
    b = results.get("B");
  assert.equal(a.minutes, 60);
  assert.equal(a.views, 700);
  assert.equal(a.ios + b.ios, 2);
  assert.equal(a.android + b.android, 1);
  assert.equal(a.unknown + b.unknown, 1);
  assert.ok(Math.abs(a.expectedIos - 0.35) < 1e-8);
  assert.ok(Math.abs(conversion(a).rate - 0.25) < 1e-8);
  assert.equal(conversion(b), undefined);
  assert.equal(impact(reels, history.slice(0, 1), report).get("A").views, 0);
  assert.equal(impact(reels, history, { ...report, coverage: [[posted, report.end]] }).get("A").minutes, 0);
  assert.equal(impact(reels, history, { ...report, end: posted + 28 * minute }).get("A").views, 0);
});
test("first 14 days exclude later readings, gaps and counter resets", () => {
  const posted = 4 * 24 * hour;
  const reel = { id: "A", published: posted, language: "fr", country: "FR" };
  const points = [5, 7, 9, 10].map((m, i) => ({
    id: "A",
    time: posted + m * minute,
    views: [20, 50, 45, 65][i],
  }));
  const seen = [];
  minuteDeltas(reel, points, (m, n) => seen.push(n));
  assert.deepEqual(seen, [20]);
  const end = posted + 15 * 24 * hour;
  const report = {
    start: 0,
    end,
    coverage: [[0, end]],
    counts: [{ country: "FR", platform: "ios", stamp: posted / 1000, installs: 1, unknown: 0 }],
  };
  const result = impact(
    [reel],
    [
      ...points,
      { id: "A", time: posted + 14 * 24 * hour - minute, views: 100 },
      { id: "A", time: posted + 14 * 24 * hour, views: 300 },
    ],
    report,
  ).get("A");
  assert.equal(result.views, 20);
});
test("rolling Superwall reports revise overlaps without filling outage gaps", () => {
  const { mergeMinutes } = require("../../lib/versy-content/installs.ts");
  const row = { stamp: 3600, platform: "ios", country: "FR", installs: 3, unknown: 3 };
  const old = mergeMinutes(undefined, { start: 0, end: 2 * hour, counts: [row] });
  const revised = mergeMinutes(old, { start: hour, end: 3 * hour, counts: [{ ...row, installs: 5 }] });
  assert.equal(revised.counts.length, 1);
  assert.equal(revised.counts[0].installs, 5);
  assert.deepEqual(mergeMinutes(revised, { start: 6 * hour, end: 9 * hour, counts: [] }).coverage, [
    [0, 3 * hour],
    [6 * hour, 9 * hour],
  ]);
});

test("archive retries preserve the measured checkpoints and never queue historical posts", async (t) => {
  const f = fixture(t);
  const post = {
    title: "La prière",
    style: "Classic",
    caption: "Caption",
    permalink: "https://www.instagram.com/versy.bible.app/reel/abc123/",
    published: now - 25 * hour,
    sampled: now,
    views: 12345,
    readings: [
      { ageMinutes: 360, views: 3000 },
      { ageMinutes: 1440, views: 12000 },
    ],
  };
  await f.api("archive", post);
  await f.api("archive", post);
  const { reels } = await f.api("list");
  assert.equal(reels.length, 1);
  assert.equal(reels[0].state, "published");
  const history = await f.api("history");
  assert.equal(history.length, 2);
  const score = impact(reels, history).get(reels[0].id);
  assert.equal(score.at6, 3000);
  assert.equal(score.at24, 12000);
  assert.equal(score.minutes, 0);
  await f.tick();
  assert.equal(f.attempts, 0);
});

test("Unified Login discovery matches the exact handle and never publishes", async (t) => {
  const f = fixture(t);
  const { assignedId } = require("../../cloudflare/versy-content/instagram.ts");
  assert.equal(await assignedId(account.token, account.handle), account.id);
  await assert.rejects(assignedId(account.token, "other"), /missing/);
  assert.equal(f.attempts, 0);
});
test("10k watch checks every minute and separates qualification from sharing", async (t) => {
  const f = await setup(t);
  f.views = 9999;
  await f.tick();
  await f.tick();
  const published = f.clock;
  assert.equal((await f.read()).qualified, undefined);
  f.views = 10000;
  f.clock += 1000;
  await f.tick();
  assert.equal((await f.read()).views, 9999);
  f.clock += 60000;
  await f.tick();
  const r = await f.read();
  assert.deepEqual(r.qualified, { at: f.clock, views: 10000 });
  assert.equal(readyToShare(r, f.clock), true);
  assert.equal(readyToShare(r, published + 24 * hour + 1), false);
  assert.equal(r.shared, undefined);
  await f.api("shared", { id: r.id, at: f.clock });
  assert.equal(readyToShare(await f.read(), f.clock), false);
  assert.equal(f.attempts, 1);
});
test("direct and expired Reels cannot qualify at 10k", async (t) => {
  const f = await setup(t, 200);
  f.views = 19000;
  await f.tick();
  await f.tick();
  assert.equal((await f.read()).qualified, undefined);
  assert.equal(readyToShare(await f.read(), f.clock), false);
});
test("last-minute first-day reading counts but no new qualification after the deadline", async (t) => {
  const f = await setup(t);
  await f.tick();
  await f.tick();
  const published = f.clock;
  f.clock = published + 24 * hour - 120000;
  await f.tick();
  f.views = 12000;
  f.clock += 60000;
  await f.tick();
  assert.equal(readyToShare(await f.read(), f.clock), true);
  f.clock = published + 24 * hour + 1;
  await f.tick();
  assert.equal(readyToShare(await f.read(), f.clock), false);
});
test("imported posts need explicit trial confirmation and late readings never qualify", async (t) => {
  const f = fixture(t);
  f.posts = [
    {
      id: "444",
      timestamp: new Date(now - hour).toISOString(),
      media_product_type: "REELS",
      permalink: "https://www.instagram.com/reel/abcd/",
    },
  ];
  f.views = 20000;
  const r = (await f.api("sync", {})).reels[0];
  await f.tick();
  assert.equal((await f.api("list")).reels[0].qualified, undefined);
  await f.api("confirm-trial", { id: r.id });
  f.clock += 24 * hour;
  await f.tick();
  assert.equal((await f.api("list")).reels[0].qualified, undefined);
});

test("local view refresh preserves curated archives and never infers trial status", async (t) => {
  const f = fixture(t);
  f.env.CONTENT_PUBLISH = "off";
  f.env.CONTENT_ACCOUNTS = "[]";
  const post = {
    title: "La croix",
    style: "Classic",
    caption: "Caption",
    permalink: "https://www.instagram.com/versy.bible.app/reel/abc123/",
    published: now - 20 * hour,
    sampled: now - hour,
    views: 100,
  };
  const old = await f.api("archive", post);
  const sample = {
    ...post,
    title: "Generic",
    style: "Instagram",
    sampled: now,
    views: 10200,
    observed: true,
  };
  await f.api("archive", sample);
  await f.api("archive", sample);
  await f.api("archive", { ...sample, sampled: now - 60000, views: 9400 });
  const { reels } = await f.api("list");
  assert.deepEqual(reels, [{ ...old, sampled: now, views: 10200 }]);
  assert.equal(readyToShare(reels[0], now), false);
  assert.deepEqual(await f.api("history"), [
    { id: old.id, time: now - 60000, views: 9400 },
    { id: old.id, time: now, views: 10200 },
  ]);
  assert.equal(f.attempts, 0);
});

test("Cloudflare catch-up preserves local overlap, missed polls and idempotent imports", async (t) => {
  const f = fixture(t);
  f.env.CONTENT_PUBLISH = "off";
  f.env.CONTENT_ACCOUNTS = "[]";
  const post = {
    title: "Test",
    style: "Instagram",
    caption: "",
    permalink: "https://www.instagram.com/versy.bible.app/reel/sample/",
    published: now - hour,
    sampled: now - 180000,
    views: 100,
    observed: true,
  };
  const old = await f.api("archive", post);
  const batch = {
    ...post,
    sampled: now,
    views: 180,
    snapshots: [
      [now - 178000, 101],
      [now - 60000, 150],
      [now, 180],
    ],
  };
  await f.api("archive", batch);
  await f.api("archive", batch);
  await assert.rejects(f.api("archive", { ...batch, snapshots: [[now + 1, 200]] }));
  assert.deepEqual(await f.api("history"), [
    { id: old.id, time: now - 180000, views: 100 },
    { id: old.id, time: now - 60000, views: 150 },
    { id: old.id, time: now, views: 180 },
  ]);
  assert.equal(f.attempts, 0);
});

test("Reel radar counts measured Reels once by Paris publication date and keeps unknowns separate", () => {
  const { radar } = require("../../lib/versy-content/radar.ts");
  const post = { published: Date.parse("2026-12-13T23:10:00Z"), language: "fr", views: 10000 };
  const reels = [
    post,
    { ...post, views: 0 },
    { ...post, views: undefined },
    { ...post, language: "en" },
    { ...post, published: post.published - hour },
    { ...post, published: undefined },
  ];
  const { rows, measured, cards } = radar(reels, "2026-12-14", "2026-12-17", "Day", "FR");
  assert.equal(rows.length, 3);
  assert.equal(measured, 2);
  assert.deepEqual(
    cards.map((c) => c.total),
    [10000, undefined, undefined, 1],
  );
  assert.deepEqual(
    cards[0].bars.map((b) => b.count),
    [10000, undefined, undefined, undefined],
  );
  const week = radar(reels, "2026-12-07", "2026-12-17", "Week", "All languages");
  assert.deepEqual(
    week.cards[0].bars.map((b) => b.count),
    [10000, 20000],
  );
  assert.equal(week.cards[3].total, 3);
  assert.equal(radar([], "2026-12-14", "2026-12-17", "Day", "FR").cards[1].total, undefined);
});

test("local schedule uses seven calendar days per account and excludes drafts and review holds", () => {
  const { scheduleWeek } = require("../../lib/versy-content/schedule.ts");
  const at = Date.parse("2026-03-28T22:30Z");
  const accounts = [account, { ...account, id: "uk", zone: "Europe/London", language: "en" }];
  const reels = ["queued", "processing", "publishing", "review", "draft", "failed", "published"].map(
    (state, i) => ({ id: String(i), account: account.id, at: at + hour, state }),
  );
  reels.push(
    { id: "uk", account: "uk", at: at + hour, state: "queued" },
    { id: "late", account: account.id, at: at + 7 * 24 * hour, state: "queued" },
  );
  const [fr, uk] = scheduleWeek({ accounts, reels }, at);
  assert.equal(fr.days.length, 7);
  assert.equal(fr.total, 3);
  assert.equal(fr.days[1].reels.length, 3);
  assert.equal(uk.days[0].reels.length, 1);
  assert.equal(scheduleWeek({ accounts, reels }, at, "FR").length, 1);
  assert.equal(scheduleWeek({ accounts: [], reels: [] }, at)[0].total, 0);
});
test("minute sampling applies to direct Reels, stops at 14 days and retains compact runs", async (t) => {
  const f = await setup(t, 200);
  await f.tick();
  await f.tick();
  const published = f.clock;
  for (let i = 1; i <= 3; i++) {
    f.clock = published + i * minute;
    await f.tick();
    await f.tick();
  }
  const points = await f.api("history");
  assert.equal(points.length, 4);
  const spans = await f.api("series");
  assert.equal(spans.length, 1);
  assert.equal(spans[0].until, published + 3 * minute);
  f.clock = published + 14 * 24 * hour;
  await f.tick();
  f.clock += minute;
  await f.tick();
  assert.equal((await f.api("history")).length, 4);
  assert.equal(f.attempts, 1);
});

test("Live studio refreshes through D1 without an Instagram connection or publishing", async (t) => {
  const f = fixture(t);
  f.env.CONTENT_PUBLISH = "off";
  f.env.CONTENT_ACCOUNTS = "[]";
  const frames = [
    { minute: 11, sampled: now - 60000, counters: '{"123":30}' },
    { minute: 12, sampled: now, counters: '{"123":40}' },
  ];
  const reels = [
    { id: "123", account: "17841462956655740", published: now - hour, title: "Test", code: "ig123" },
  ];
  f.env.RADAR = {
    prepare: (sql) => ({
      bind: (cursor) => ({ all: () => ({ results: frames.filter((p) => p.minute > cursor) }) }),
      all: () => {
        assert.match(sql, /FROM reels/);
        return { results: reels };
      },
    }),
  };
  await f.tick();
  await f.tick();
  const data = await f.api("list");
  assert.equal(data.reels.length, 1);
  assert.equal(data.reels[0].views, 40);
  assert.equal(data.enabled, false);
  assert.deepEqual(data.accounts, []);
  assert.equal((await f.api("history")).length, 2);
  assert.equal(f.attempts, 0);
});

test("Download cards weight signed estimates by matched views and keep missing days distinct", () => {
  const { radar } = require("../../lib/versy-content/radar.ts");
  const posted = Date.parse("2026-12-14T10:00:00Z");
  const reels = ["one", "two", "few", "other", "quiet"].map((id, i) => ({
    id,
    published: posted + (i === 4 ? 86400000 : 0),
    views: 50000,
    language: id === "other" ? "en" : "fr",
  }));
  const result = { minutes: 60, views: 1000, ios: 4, android: 2, expectedIos: 1, expectedAndroid: 1 };
  const scores = new Map([
    ["one", result],
    ["two", { ...result, ios: 1, android: 1, views: 3000 }],
    ["few", { ...result, views: 499 }],
    ["other", result],
    ["quiet", { ...result, android: 0, ios: 1 }],
  ]);
  const { cards, eligible, matched } = radar(reels, "2026-12-14", "2026-12-16", "Day", "FR", scores);
  assert.deepEqual(
    cards[1].bars.map((p) => p.count),
    [4, 0, undefined],
  );
  assert.deepEqual(
    cards[2].bars.map((p) => p.count),
    [0.1, 0, undefined],
  );
  assert.equal(eligible, 3);
  assert.equal(matched, 5000);
  assert.equal(cards[1].total, 3);
  assert.equal(cards[2].total, 0.06);
  assert.equal(radar(reels, "2026-12-14", "2026-12-16", "Week", "FR", scores).cards[2].bars[0].count, 0.06);
});

test("Only France contributes to French Reels and Spain to Spanish Reels, with separate baselines", () => {
  const posted = 4 * 24 * hour,
    end = posted + 90 * minute;
  const reels = [
    ["fr", "FR"],
    ["es", "ES"],
    ["fr", "CA"],
    ["es", "MX"],
    ["en", "FR"],
    ["es", "FR"],
    ["fr", "ES"],
  ].map(([language, country]) => ({ id: language + country, language, country, published: posted }));
  const history = reels.map(({ id }) => ({ id, time: posted, views: 1000, until: posted + 59 * minute }));
  const counts = ["FR", "ES", "CA", "MX", "BE"].flatMap((country, i) =>
    [0, 1].flatMap((d) =>
      ["ios", "android"].map((platform) => ({
        country,
        stamp: (posted - d * 24 * hour) / 1000,
        platform,
        installs: (i + 1) * (d ? 3 : 2),
        unknown: 0,
      })),
    ),
  );
  const report = { start: 0, end, coverage: [[0, end]], counts };
  const out = impact(reels, history, report);
  assert.equal(out.get("frFR").ios, 2);
  assert.equal(out.get("frFR").android, 2);
  assert.equal(out.get("esES").ios, 4);
  assert.equal(out.get("esES").android, 4);
  assert.ok(Math.abs(out.get("frFR").expectedIos - 0.375) < 1e-8);
  assert.ok(Math.abs(out.get("esES").expectedIos - 0.75) < 1e-8);
  for (const id of ["frCA", "esMX", "enFR", "esFR", "frES"]) assert.equal(out.get(id).minutes, 0);
  const limited = impact(reels, history, {
    ...report,
    countryCoverage: { FR: [[0, end]], ES: [[posted, end]] },
  });
  assert.equal(limited.get("esES").minutes, 0);
  assert.equal(limited.get("frFR").minutes, 60);
});

test("Adding a target country cannot reinterpret older France-only hours as zero installs", () => {
  const { mergeMinutes } = require("../../lib/versy-content/coverage.ts");
  const row = { stamp: 3600, platform: "ios", country: "FR", installs: 1, unknown: 1 };
  const historic = mergeMinutes(undefined, { start: 0, end: 6 * hour, counts: [row] });
  const next = mergeMinutes(historic, {
    start: 4 * hour,
    end: 10 * hour,
    counts: [
      { ...row, stamp: 18000 },
      { ...row, stamp: 18000, country: "ES" },
    ],
  });
  assert.deepEqual(next.countryCoverage, { FR: [[0, 10 * hour]], ES: [[4 * hour, 10 * hour]] });
});

test("chart spikes use non-paid country counts once and select the peak by views", () => {
  const posted = 8 * 24 * hour + 17 * minute;
  const end = posted + 4 * hour;
  const reels = ["A", "B"].map((id) => ({ id, language: "fr", country: "FR", published: posted }));
  const chart = (id, ratio) =>
    [15, 30, 45, 60, 90, 120, 150, 180, 210, 240].map((age, i) => ({
      id,
      time: posted + age * minute,
      views: ratio * [50, 100, 150, 300, 450, 600, 750, 900, 1100, 1300][i],
    }));
  const history = [...chart("A", 3), ...chart("B", 2)];
  const counts = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((d) =>
    [0, 1, 2, 3].map((h) => ({
      country: "FR",
      platform: "ios",
      stamp: (posted - d * 24 * hour + h * hour) / 1000,
      installs: d ? 5 : h ? 10 : 50,
      unknown: 0,
    })),
  );
  counts.push({ ...counts[0], country: "CA", installs: 1000 });
  const report = { start: 0, end, coverage: [[0, end]], counts };
  const result = impact(reels, history, report);
  const a = result.get("A"),
    b = result.get("B");
  assert.equal(a.chartHours, 4);
  assert.equal(a.views, 3900);
  assert.equal(a.ios + b.ios, 80);
  assert.ok(Math.abs(a.expectedIos - 12) < 1e-8);
  assert.equal(a.peak.start, posted + hour);
  assert.equal(a.peak.views, 3000);
  assert.equal(a.peak.opens, 18);
  assert.equal(a.peak.opens + b.peak.opens, 30);
  assert.equal(
    impact(reels, history, {
      ...report,
      coverage: [
        [0, posted + hour],
        [posted + 2 * hour, end],
      ],
    }).get("A").chartHours,
    3,
  );
  assert.equal(
    impact(
      reels,
      history.filter((p) => p.time > posted + 45 * minute),
      report,
    ).get("A").views,
    0,
  );
  assert.equal(impact(reels, history, { ...report, coverage: [[posted, end]] }).get("A").views, 0);
});

test("continuous minute readings take precedence and also report the busiest three hours", () => {
  const posted = 5 * 24 * hour,
    end = posted + 5 * hour;
  const r = { id: "A", published: posted, language: "fr", country: "FR" };
  const history = Array.from({ length: 241 }, (_, m) => ({
    id: r.id,
    time: posted + m * minute,
    views: (m + 1) * 10,
  }));
  const counts = [
    { country: "FR", platform: "android", stamp: (posted + 65 * minute) / 1000, installs: 10, unknown: 10 },
  ];
  const a = impact([r], history, { start: 0, end, coverage: [[0, end]], counts }).get(r.id);
  assert.equal(a.chartHours, undefined);
  assert.equal(a.views, 2410);
  assert.equal(a.peak.views, 1800);
  assert.ok(Math.abs(a.peak.opens - 10) < 1e-8);
  assert.ok(Math.abs(a.android - 10) < 1e-8);
});

test("agent tags archive or draft without changing a caption, schedule or observation", async (t) => {
  const f = fixture(t);
  await f.api("source", source);
  await f.api("draft", { ...draft, cta: "explain", videoStyle: "finn" });
  await f.api("draft", draft);
  assert.equal((await f.read()).cta, "explain");
  const row = {
    ...draft,
    id: crypto.randomUUID(),
    style: "Instagram",
    views: 601,
    permalink: "https://www.instagram.com/versy.bible.app/reel/xyz/",
    published: now - 2 * hour,
    sampled: now - minute,
    observed: true,
  };
  const before = await f.api("archive", row);
  const data = { id: before.id, cta: "lock_screen", videoStyle: "pier" };
  assert.deepEqual(await f.api("tag", data), { ...before, ...data });
  await assert.rejects(f.api("tag", { ...data, cta: "invented" }));
  await assert.rejects(f.api("tag", { ...data, caption: "changed" }));
  const next = await f.api("archive", { ...row, sampled: now, views: 700 });
  assert.equal(next.cta, data.cta);
  assert.equal(next.videoStyle, data.videoStyle);
  assert.equal(next.views, 700);
  assert.equal((await f.api("history")).length, 2);
  assert.equal(f.attempts, 0);
});

test("CTA and style comparisons weight matched traffic, preserve no lift and separate markets", () => {
  const { breakdown } = require("../../lib/versy-content/radar.ts");
  const base = {
    language: "fr",
    country: "FR",
    published: now,
    views: 100000,
    cta: "lock_screen",
    videoStyle: "classic",
  };
  const posts = [
    { ...base, id: "a" },
    { ...base, id: "b", videoStyle: "finn" },
    { ...base, id: "c", cta: "explain" },
    { ...base, id: "d", cta: undefined, videoStyle: undefined },
    { ...base, id: "e", country: "ES", language: "es" },
    { ...base, id: "f", published: undefined },
  ];
  const sample = { minutes: 60, views: 1000, ios: 4, android: 1, expectedIos: 1, expectedAndroid: 0 };
  const scores = new Map([
    ["a", sample],
    ["b", { ...sample, views: 3000, ios: 0, android: 0 }],
    ["c", { ...sample, ios: 0, android: 0 }],
    ["d", { ...sample, views: 480 }],
    ["e", sample],
  ]);
  const sections = breakdown(posts, scores, false);
  const [cta, style] = sections.filter((s) => s.market === "FR");
  assert.equal(cta.groups[0].rate, 0.075);
  assert.equal(cta.groups[0].matched, 4000);
  assert.equal(cta.groups[0].total, 2);
  assert.equal(cta.groups[1].rate, 0);
  assert.equal(cta.groups[2].rate, undefined);
  assert.equal(style.groups[0].rate, 0.15);
  assert.equal(sections[0].groups[0].rate, 0.4);
  const combined = breakdown(posts, scores, true).find((s) => s.market === "FR");
  assert.equal(combined.groups.length, 4);
  assert.equal(combined.groups[0].name, "Classic · Lock-screen verse");
  assert.equal(combined.groups[0].rate, 0.4);
});

test("an older backfill extends the country baseline even after a newer mirror was created", () => {
  const { mergeMinutes } = require("../../lib/versy-content/coverage.ts");
  const row = { stamp: 3600, platform: "ios", country: "FR", installs: 1, unknown: 1 };
  const prior = mergeMinutes(undefined, { start: hour, end: 2 * hour, counts: [row] });
  const backfill = mergeMinutes(prior, { start: 0, end: 2 * hour, counts: [{ ...row, stamp: 0 }, row] });
  assert.equal(backfill.start, 0);
  assert.deepEqual(backfill.countryCoverage.FR, [[0, 2 * hour]]);
  assert.equal(backfill.counts.length, 2);
});

test("the 14-day estimate survives expiry of raw minute history and never triggers a post", async (t) => {
  const f = fixture(t);
  f.env.CONTENT_PUBLISH = "off";
  f.env.CONTENT_ACCOUNTS = "[]";
  const published = now - 16 * 24 * hour;
  const row = await f.api("archive", {
    ...draft,
    permalink: "https://www.instagram.com/versy.bible.app/reel/past/",
    published,
    sampled: published + hour,
    views: 800,
    readings: [15, 30, 45, 60].map((ageMinutes) => ({ ageMinutes, views: ageMinutes * 10 })),
  });
  const report = {
    start: published - 7 * 24 * hour,
    end: now,
    counts: JSON.stringify([
      { stamp: published / 1000, platform: "ios", country: "FR", installs: 3, unknown: 3 },
    ]),
  };
  f.env.RADAR = {
    prepare: (sql) => ({
      bind: () => ({ all: () => ({ results: [] }) }),
      all: () => ({ results: sql.includes("FROM reports") ? [report] : [] }),
    }),
  };
  f.clock = Math.ceil(now / hour) * hour;
  await f.tick();
  f.clock += 65 * 24 * hour;
  await f.tick();
  const studio = await f.api("list");
  assert.equal((await f.api("series")).length, 0);
  const score = impact(studio.reels, []).get(row.id);
  assert.equal(score.views, 600);
  assert.equal(conversion(score).rate, 0.5);
  assert.equal(f.attempts, 0);
});

test("platform lift is independent for rows, cards, bars and creative comparisons", () => {
  const { estimateForWindow } = require("../../lib/versy-content/impact.ts");
  const { radar, breakdown } = require("../../lib/versy-content/radar.ts");
  const post = {
    id: "p",
    language: "fr",
    country: "FR",
    cta: "lock_screen",
    videoStyle: "finn",
    published: Date.parse("2026-12-15T12:00Z"),
    views: 9000,
  };
  for (const [ios, android, positive] of [
    [3, 15, "Android"],
    [15, 3, "iOS"],
  ]) {
    const score = { minutes: 180, views: 2000, ios, android, expectedIos: 10, expectedAndroid: 10 };
    const scores = new Map([[post.id, score]]);
    for (const platform of ["All platforms", "iOS", "Android"]) {
      const installs = platform === positive || platform === "All platforms" ? 5 : 0;
      assert.equal(conversion(score, platform).net, installs);
      assert.equal(estimateForWindow(score, platform).rate, installs / 20);
      const report = radar([post], "2026-12-15", "2026-12-15", "Day", "FR", scores, platform);
      assert.equal(report.matched, 2000);
      assert.equal(report.cards[1].total, installs);
      assert.equal(report.cards[2].total, installs / 20);
      assert.equal(report.cards[2].bars[0].count, installs / 20);
      for (const both of [true, false])
        for (const section of breakdown([post], scores, both, platform)) {
          const measured = section.groups.find((g) => g.matched);
          assert.equal(measured.downloads, installs);
          assert.equal(measured.rate, installs / 20);
        }
    }
  }
});

test("Reel proceeds use the unrounded platform mix and same-market eight-day APPU", () => {
  const { reelValue, breakdown } = require("../../lib/versy-content/radar.ts");
  const benchmarks = {
    rows: [
      { country: "ES", platform: "ios", installs: 100, net: 400, missingMoney: 0 },
      { country: "FR", platform: "ios", installs: 100, net: 125, missingMoney: 0 },
      { country: "FR", platform: "android", installs: 40, net: 10, missingMoney: 0 },
    ],
  };
  const lift = { ios: 1.25, android: 0.75 };
  const estimate = (market, os) => reelValue(lift, market, os, benchmarks);
  assert.deepEqual(estimate("FR", "All platforms"), { appu: 0.875, proceeds: 1.75 });
  assert.deepEqual(estimate("FR", "Android"), { appu: 0.25, proceeds: 0.1875 });
  assert.deepEqual(estimate("ES", "All platforms"), {});
  assert.deepEqual(estimate("ES", "iOS"), { appu: 4, proceeds: 5 });
  assert.deepEqual(reelValue(undefined, "FR", "iOS", benchmarks), {});
  assert.deepEqual(reelValue({ ios: -1, android: 0 }, "FR", "All platforms", benchmarks), { proceeds: 0 });
  const a = { country: "FR", published: now, views: 1000, cta: "explain", videoStyle: "classic" };
  const score = { ...lift, expectedIos: 0, expectedAndroid: 0, minutes: 60, views: 1000 };
  const posts = [{ ...a, id: "1" }, { ...a, id: "2" }];
  const scores = new Map([["1", score], ["2", { ...score, ios: 0, expectedIos: 2 }]]);
  for (const combined of [true, false]) {
    for (const section of breakdown(posts, scores, combined, "All platforms", benchmarks)) {
      const row = section.groups.find((g) => g.matched);
      assert.equal(row.downloads, 1.5);
      assert.equal(row.appu, 0.25);
      assert.equal(row.proceeds, 0.375);
    }
  }
  benchmarks.rows[2].missingMoney = 1;
  assert.deepEqual(estimate("FR", "All platforms"), {});
  assert.deepEqual(estimate("FR", "iOS"), { appu: 1.25, proceeds: 1.5625 });
});

test("Reel APPU excludes tagged acquisitions and incomplete install dates", () => {
  const { reelProceedsSql, reportSql } = require("../../lib/meta-ads/queries.ts");
  const query = reelProceedsSql("2026-11-11", "2026-12-09", ["FR"]);
  assert.match(query, /WHERE lower\(trim\(src\)\) IN \('','organic'\).*!='true' AND empty\(raw_cid\)/);
  assert.match(query, /day < toDate\('2026-12-09'\) AND country IN \('FR'\)/);
  assert.match(query, /l.occurred < p.installed_ms\+691200000/);
  assert.match(query, /refund=1,-abs/);
  assert.doesNotMatch(reportSql("2026-11-11"), /AND empty\(raw_cid\)/);
});

test("French Android keeps the pre-launch background in live and historical matches, even after raw expiry", () => {
  const { androidBackground } = require("../../lib/versy-content/markets.ts");
  const launch = Date.UTC(2026, 11, 9, 8);
  assert.equal(androidBackground("FR", launch / minute - 1), undefined);
  assert.equal(androidBackground("ES", launch / minute), undefined);
  const weekly = Array.from({ length: 28 }, (_, i) => androidBackground("FR", launch / minute + 360 * i) * 360);
  assert.ok(Math.abs(weekly.reduce((a, b) => a + b) - 26) < 1e-8);
  const posted = launch + 45 * 24 * hour;
  const start = posted - 7 * 24 * hour, end = posted + 4 * hour;
  const counts = [];
  for (let d = 0; d < 8; d++)
    for (const platform of ["android", "ios"])
      for (let h = 0; h < 3; h++)
        counts.push({ stamp: (posted - d * 24 * hour + h * hour) / 1000, platform, country: "FR", installs: 2, unknown: 2 });
  const report = { start, end, counts, coverage: [[start, end]] };
  const reel = { id: "x", country: "FR", language: "fr", published: posted };
  const chart = [15,30,45,60,90,120].map((m) => ({ id: "x", time: posted + m * minute, views: 5 * m }));
  const live = Array.from({ length: 120 }, (_, m) => ({ id: "x", time: posted + m * minute, views: (m + 1) * 5 }));
  const historic = impact([reel], chart, report).get("x");
  assert.equal(historic.views, 600);
  assert.equal(historic.chartHours, 2);
  assert.equal(historic.android, 4);
  assert.ok(Math.abs(historic.expectedIos - 4) < 1e-8);
  assert.ok(Math.abs(historic.expectedAndroid - 8 * 2 / 42) < 1e-8);
  const current = impact([reel], live, report).get("x");
  assert.equal(current.views, 600);
  assert.ok(Math.abs(current.expectedAndroid - 8 * 149 / (7 * 360)) < 1e-8);
  assert.ok(Math.abs(current.expectedIos - 2 * 149 / 60) < 1e-8);
});
