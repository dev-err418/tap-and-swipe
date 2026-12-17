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
const { impact } = require("../../lib/versy-content/impact.ts");
const { StudioQueue } = require("../../cloudflare/versy-content/queue.ts");
const worker = require("../../cloudflare/versy-content/worker.ts").default;
const gateway = require("../../cloudflare/versy-pulse/worker.ts").default;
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
      return { toArray: () => rows };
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
test("dates count creation, variants and publications separately", () => {
  const items = entries({
    sources: [source],
    reels: [
      { ...draft, created: now, published: now + 24 * hour },
      { ...draft, id: "child", created: now, parent: draft.id },
    ],
  });
  for (const s of ["Sourcing", "Creation", "Iteration", "Published"])
    assert.equal(activity(items, s, "2026-12-01", "2026-12-18", "Week").total, 1);
  assert.equal(activity(items, "Published", "2026-12-17", "2026-12-17", "Day").total, 0);
});
test("country matching excludes ambiguous and incomplete hours and never double counts", () => {
  const reels = ["A", "B"].map((id) => ({ id, country: "FR", published: hour }));
  const history = [
    ["A", 0, 700, 1100, 2000],
    ["B", 0, 300, 700],
  ].flatMap(([id, ...values]) => values.map((views, i) => ({ id, time: (i + 1) * hour, views })));
  const report = {
    start: hour,
    end: 4 * hour,
    counts: [
      { country: "FR", stamp: 3600, platform: "ios", installs: 2 },
      { country: "DE", stamp: 3600, platform: "ios", installs: 7 },
      { country: "FR", stamp: 7200, platform: "ios", installs: 5 },
    ],
  };
  const m = impact(reels, history, report);
  assert.deepEqual(m.get("A"), { views: 1000, hours: 1, ios: 2, android: 0 });
  assert.equal(m.get("B").hours, 0);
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
  assert.equal(score.hours, 0);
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
test("10k watch checks every five minutes and separates qualification from sharing", async (t) => {
  const f = await setup(t);
  f.views = 9999;
  await f.tick();
  await f.tick();
  const published = f.clock;
  assert.equal((await f.read()).qualified, undefined);
  f.views = 10000;
  f.clock += 4 * 60000;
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
    title: "La croix", style: "Classic", caption: "Caption",
    permalink: "https://www.instagram.com/versy.bible.app/reel/abc123/",
    published: now - 20 * hour, sampled: now - hour, views: 100,
  };
  const old = await f.api("archive", post);
  const sample = { ...post, title: "Generic", style: "Instagram", sampled: now, views: 10200, observed: true };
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
