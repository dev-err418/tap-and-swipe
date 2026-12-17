import assert from "node:assert/strict";
import test from "node:test";
import worker from "../../cloudflare/analytics-refresh/worker";

test("Versy's scheduled run refreshes ROAS first and surfaces a failed refresh", async (t) => {
  const jobs: { kind: string; period: string; appId: string }[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    jobs.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: jobs.length === 1 ? 502 : 200 });
  });
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  await assert.rejects(worker.scheduled({ cron: "20,50 * * * *" }, {
    ANALYTICS_ORIGIN: "https://example.com", CRON_SECRET: "test-only",
  }), /meta-roas:month/);
  assert.deepEqual(jobs[0], { appId: "versy", kind: "meta-roas", period: "month" });
  assert.equal(jobs.length, 16);
});

test("Worker refreshes each Poky job without following redirects or forwarding credentials", async (t) => {
  const requests: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    requests.push(init);
    assert.equal(init.redirect, "manual");
    return new Response("{}", { status: requests.length === 1 ? 302 : 200 });
  });
  t.mock.method(console, "log", () => {});
  t.mock.method(console, "error", () => {});
  await assert.rejects(worker.scheduled({ cron: "10,40 * * * *" }, {
    ANALYTICS_ORIGIN: "https://example.com", CRON_SECRET: "test-only",
  }), /experiments:month/);
  assert.equal(requests.length, 7);
  assert.equal(new Set(requests.map((r) => r.body)).size, 7);
});

test("the dashboard refreshes independently every ten minutes and prewarms D8 every four hours", async t => {
  const jobs: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    assert.equal(init.redirect, "manual");
    jobs.push(JSON.parse(String(init.body)).kind);
    return new Response("{}");
  });
  t.mock.method(console, "log", () => {});
  const run = (time: string) => worker.scheduled({
    cron: "2,12,22,32,42,52 * * * *", scheduledTime: Date.parse("2026-12-17T" + time + "Z"),
  }, { ANALYTICS_ORIGIN: "https://example.com", CRON_SECRET: "test-only" });
  await run("12:02");
  await run("12:12");
  await run("13:02");
  const regular = ["meta-history", "lab-ios", "lab-android"];
  assert.deepEqual(jobs, [...regular, "reel-benchmarks", ...regular, ...regular]);
});
