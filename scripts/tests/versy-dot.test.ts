import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import type { DurableObjectState } from "@cloudflare/workers-types";
import { parseSubscription, reviewEvent, VersyDotReviews } from "../../cloudflare/analytics-refresh/versy-dot-events";
import { buildVersySuperwallQuery } from "../../lib/versy-dot-superwall";

const recipient = "https://connectors.api.openai.com/webhook/mcp-events/abcdefghijklmnop";
const secretBytes = Buffer.alloc(32, 7);
const secret = `whsec_${secretBytes.toString("base64")}`;
const owner = "a".repeat(64);

function subscription(url = recipient) {
  return parseSubscription({ name: reviewEvent, delivery: { mode: "webhook", url, secret } }, owner, true);
}

test("Due events verify and sign delivery, retry failures, and remember successful review IDs", async t => {
  const values = new Map<string, unknown>();
  const entries = {
    async get(key: string) { return values.get(key); },
    async put(key: string, value: unknown) { values.set(key, value); },
  };
  const storage = {
    ...entries,
    async transaction(fn: (transaction: typeof entries) => Promise<unknown>) { return fn(entries); },
  };
  const state = new VersyDotReviews({ storage } as unknown as DurableObjectState, {
    VERSY_DOT_CONNECT_SHA256: owner, CRON_SECRET: "fixture", ANALYTICS_ORIGIN: "https://example.com",
  });
  const input = await subscription();
  assert.ok(input);
  assert.equal(await subscription("https://example.com/webhook/mcp-events/abcdefghijklmnop"), undefined);

  const due = new Date(Date.now() - 3_000).toISOString();
  const ids: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (new URL(url).hostname === "example.com") {
      assert.equal(headers.get("authorization"), "Bearer fixture");
      return Response.json({ checks: [
        { id: "due-review", checkAt: due }, { id: "future-review", checkAt: new Date(Date.now() + 60_000).toISOString() },
      ] });
    }
    assert.equal(String(url), recipient);
    assert.equal(init.redirect, "manual");
    assert.equal(headers.get("authorization"), null);
    const id = headers.get("webhook-id")!;
    const expected = createHmac("sha256", secretBytes)
      .update(`${id}.${headers.get("webhook-timestamp")}.${init.body}`).digest("base64");
    assert.equal(headers.get("webhook-signature"), `v1,${expected}`);
    const payload = JSON.parse(String(init.body));
    if (payload.type === "verification") return Response.json({ challenge: payload.challenge });
    assert.equal(payload.name, reviewEvent);
    assert.deepEqual(payload.data, { check_id: "due-review" });
    ids.push(id);
    return new Response(null, { status: ids.length === 1 ? 502 : 204 });
  });

  const registered = await state.fetch(new Request("https://test/subscribe", { method: "POST", body: JSON.stringify(input) }));
  assert.equal(registered.status, 200);
  const poll = () => state.fetch(new Request("https://test/due", { method: "POST" }));
  assert.equal((await poll()).status, 502);
  assert.deepEqual(await (await poll()).json(), { delivered: 1, retry: false });
  assert.deepEqual(await (await poll()).json(), { delivered: 0, retry: false });
  assert.equal(ids.length, 2);
  assert.equal(ids[0], ids[1]);
});

test("Ad hoc analytics only compose bounded reads for the selected Versy application", () => {
  const base = { platform: "android", view: "subscriptions", from: "2026-12-03", to: "2026-12-07", group_by: ["day", "country"] };
  const result = buildVersySuperwallQuery(base);
  assert.ok(result);
  assert.match(result.sql, /applicationId = 58115 AND isSandbox = 0/);
  assert.match(result.sql, /integration = 'google_play'/);
  assert.equal(buildVersySuperwallQuery({ ...base, platform: "glow" }), undefined);
  assert.equal(buildVersySuperwallQuery({ ...base, group_by: ["appUserId"] }), undefined);
  assert.equal(buildVersySuperwallQuery({ ...base, group_by: ["day", "day"] }), undefined);
  assert.equal(buildVersySuperwallQuery({ ...base, to: "2027-12-07" }), undefined);
  assert.equal(buildVersySuperwallQuery({ ...base, country: "France" }), undefined);
});
