import test from "node:test";
import assert from "node:assert/strict";
import type { DurableObjectStorage } from "@cloudflare/workers-types";
import { detect, parseTotals, sampleRevenue, summarize, watchChecks, watchConfig } from "../../cloudflare/analytics-refresh/versy-watch";

const hour = 3600000;
const start = Date.parse("2026-12-13T22:50:00Z");
const config = { start, common: "private", first: "first", daily: "daily", watch: "watch", background: "context" };
const due = (at: number) => watchChecks(config, { signals: [] }, at).filter(c => Date.parse(c.checkAt) <= at);
test("An opt-in private review starts once, skips past slots, remains retrievable, and replaces the 9am scan in Lisbon", () => {
  assert.equal(watchConfig("oops"), undefined);
  assert.equal(watchConfig("{}"), undefined);
  assert.deepEqual(watchConfig(JSON.stringify(config)), config);
  assert.deepEqual(due(start).map(c => c.id), ["watch-first-" + start]);
  assert.equal(due(start + 11 * 60000).length, 1);
  const at = Date.parse("2026-12-15T09:00:00Z");
  assert.deepEqual(due(at).map(c => c.id), ["watch-daily-" + at]);
  const summer = Date.parse("2027-07-02T08:00:00Z");
  assert.deepEqual(due(summer).map(c => c.id), ["watch-daily-" + summer]);
  assert.equal(due(summer + hour).filter(c => c.id.startsWith("watch-hour")).length, 1);
  const id = "watch-hour-" + (summer + hour);
  assert.ok(watchChecks(config, { signals: [] }, summer + 3 * hour, id).some(c => c.id === id));
  assert.ok(!due(summer + 3 * hour).some(c => c.id === id));
  for (const [day, expected] of [["2027-03-28", 8], ["2027-10-31", 9]] as const) {
    const now = Date.parse(day + "T" + String(expected).padStart(2, "0") + ":00:00Z");
    assert.deepEqual(due(now).map(c => c.id), ["watch-daily-" + now]);
  }
});

const row = (day: string, net: number, paid: number, refunds = 0) => ({
  day, net_proceeds_usd: net, billed_transactions: String(paid), trial_starts: "2", upfront_purchases: "1",
  trial_conversions: "0", refunds,
});
test("A UTC reset does not invent a drop. Ingestion changes and refunds stay separate from charges", () => {
  const at = Date.parse("2026-12-14T00:30:00Z");
  const android = new Map();
  const before = summarize(at - hour, [], { ios: parseTotals({ rows: [row("2026-12-13", 690, 31)] }, at), android });
  const result = (net: number, paid: number, refunds = 0) => summarize(at, [{ at: at - hour, ...before.todayUTC }], {
    ios: parseTotals({ rows: [row("2026-12-13", 700, 32), row("2026-12-14", net, paid, refunds)] }, at), android,
  });
  assert.equal(result(20, 1).windows[0].ios.net_proceeds_usd, 30);
  assert.equal(detect(result(20, 1)), undefined);
  assert.ok(detect(result(120, 4)));
  assert.ok(detect(result(-70, 0, 2)));
  assert.throws(() => parseTotals({ rows: [{ day: "2026-12-13" }] }, at));
  const history = [{ at: at - 6 * hour, ...before.todayUTC }];
  const ios = parseTotals({ rows: Array.from({ length: 7 }, (_, i) => row("2026-12-" + (13 - i).toString().padStart(2,"0"), 700, 32)) }, at);
  assert.match(detect(summarize(at, history, { ios, android }))!.reason, /ralentissement/);
});
test("Sampling reuses the 5-minute scheduler, limits extra alerts and preserves the last good reading on failure", async () => {
  const values: Record<string, unknown> = {};
  const storage = {
    async get(k: string) { return structuredClone(values[k]); },
    async put(k: string | object, v?: unknown) { if (typeof k === "string") values[k] = v; else Object.assign(values, k); },
  } as unknown as DurableObjectStorage;
  let calls = 0;
  const poll = (i: number) => sampleRevenue(storage, start - 40 * 60000 + i * 60000, async query => {
    calls++;
    const input = query as { platform: string; group_by: string[] };
    assert.deepEqual(input.group_by, ["day"]);
    return { rows: input.platform === "ios" ? [row("2026-12-13", 100 + i * 12, 4 + i)] : [] };
  });
  await poll(0);
  await poll(5);
  assert.equal(calls, 2);
  assert.equal((await poll(10)).signals.length, 1);
  const ok = await poll(20);
  assert.equal(ok.signals.length, 1);
  const bad = await sampleRevenue(storage, start, async () => ({}));
  assert.equal(bad.failureSince, start);
  assert.deepEqual(bad.summary, ok.summary);
});
