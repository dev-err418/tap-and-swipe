import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { EventEmitter } from "node:events";
import https from "node:https";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../../app/api/webhooks/whop/route";
import { prisma } from "../../lib/prisma";

const signatureKey = "fixture-whop-signing-key-not-for-production";

function signedEvent(type: string, data: Record<string, unknown>, valid = true) {
  const body = JSON.stringify({ type, data });
  const id = "fixture-webhook-id";
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", valid ? signatureKey : "wrong-fixture-key")
    .update(`${id}.${timestamp}.${body}`).digest("base64");
  return new NextRequest("https://tap.example.invalid/api/webhooks/whop", {
    method: "POST",
    headers: { "webhook-id": id, "webhook-timestamp": String(timestamp), "webhook-signature": `v1,${signature}` },
    body,
  });
}

test("the signed Whop handler delegates only D1-owned membership fulfillment and keeps payment analytics", async (t) => {
  const overrides = {
    WHOP_API_KEY: "fixture-whop-api-key", WHOP_WEBHOOK_SECRET: signatureKey,
    WHOP_COMMUNITY_API_KEY: "", WHOP_COMMUNITY_WEBHOOK_SECRET: "",
    TAP_COMMUNITY_D1_REQUIRED: "true", LEGACY_COMMUNITY_ACCESS_URL: "https://website.example.invalid/community",
    LEGACY_COMMUNITY_ACCESS_SECRET: "fixture-community-key", TAP_ASO_D1_ENABLED: "true",
    TAP_ASO_D1_ORIGIN: "https://identity.example.invalid", TAP_ASO_D1_SECRET: "fixture-identity-key",
  };
  const prior = Object.fromEntries(Object.keys(overrides).map(name => [name, process.env[name]]));
  Object.assign(process.env, overrides);
  const lookups: string[] = [];
  const fulfillment: unknown[] = [];
  const reporting: string[] = [];
  const sourceReads: string[] = [];
  let bridgeRecovered = false;
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "log", () => {});
  const { findUnique } = prisma.user;
  const { findFirst, upsert } = prisma.pageEvent;
  t.after(() => {
    prisma.user.findUnique = findUnique;
    prisma.pageEvent.findFirst = findFirst;
    prisma.pageEvent.upsert = upsert;
  });
  prisma.user.findUnique = (() => Promise.resolve(null)) as unknown as typeof findUnique;
  prisma.pageEvent.findFirst = (() => Promise.resolve(null)) as typeof findFirst;
  prisma.pageEvent.upsert = ((input: { create: { sessionId: string } }) => {
    reporting.push(input.create.sessionId);
    return Promise.resolve(null);
  }) as unknown as typeof upsert;
  t.mock.method(https, "request", (url: URL, options: { headers: Record<string, string> },
    reply: (response: PassThrough & { statusCode: number }) => void) => {
    assert.equal(url.href, overrides.LEGACY_COMMUNITY_ACCESS_URL);
    assert.equal(options.headers.Authorization, `Bearer ${overrides.LEGACY_COMMUNITY_ACCESS_SECRET}`);
    return Object.assign(new EventEmitter(), { end(body: string) {
      const { operation, membershipId } = JSON.parse(body);
      assert.equal(operation, "managed");
      lookups.push(membershipId);
      const recovered = membershipId === "mem_unavailable" && bridgeRecovered;
      const response = Object.assign(new PassThrough(), {
        statusCode: membershipId === "mem_unavailable" && !recovered ? 503 : 200,
      });
      reply(response);
      response.end(JSON.stringify({ allowed: membershipId === "mem_website" || recovered }));
    } });
  });
  t.mock.method(globalThis, "fetch", async (input: URL | string, init?: RequestInit) => {
    const url = new URL(input);
    if (url.origin === "https://api.whop.com") {
      assert.match(url.pathname, /^\/api\/v1\/memberships\/mem_[a-z]+$/);
      sourceReads.push(url.pathname.split("/").at(-1)!);
      return Response.json({ member_id: null, user_id: null, metadata: {} });
    }
    assert.equal(url.href, `${overrides.TAP_ASO_D1_ORIGIN}/internal/tap/aso/v1`);
    assert.equal(new Headers(init?.headers).get("x-tap-aso-secret"), overrides.TAP_ASO_D1_SECRET);
    fulfillment.push(JSON.parse(String(init?.body)));
    return Response.json({ result: null });
  });
  const unverifiedMarkers = { community_checkout_id: "text", community_checkout_hash: "text", community_checkout_signature: "text" };
  try {
    assert.equal((await POST(signedEvent("membership.deactivated", { id: "mem_website" }, false))).status, 400);
    assert.deepEqual(lookups, []);
    for (const type of ["membership.activated", "membership.deactivated", "payment.failed"]) {
      const response = await POST(signedEvent(type, { id: "mem_website", membership: { id: "mem_website" } }));
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { received: true });
    }
    assert.deepEqual(sourceReads, []);
    assert.deepEqual(fulfillment, []);

    const payment = (id: string, membership: string) => signedEvent("payment.succeeded", {
      id, membership: { id: membership }, usd_total: 20, billing_reason: "subscription_cycle",
    });
    assert.equal((await POST(payment("pay_website", "mem_website"))).status, 200);
    assert.deepEqual(reporting, ["pay_website"]);
    assert.deepEqual(fulfillment, []);

    assert.equal((await POST(signedEvent("membership.deactivated", { id: "mem_unknown", metadata: unverifiedMarkers }))).status, 200);
    const unavailable = await POST(signedEvent("membership.deactivated", { id: "mem_unavailable" }));
    assert.equal(unavailable.status, 503);
    assert.equal(unavailable.headers.get("Retry-After"), "30");
    assert.equal((await POST(payment("pay_retry", "mem_unavailable"))).status, 503);
    assert.deepEqual(reporting, ["pay_website"]);

    bridgeRecovered = true;
    assert.equal((await POST(payment("pay_retry", "mem_unavailable"))).status, 200);
    assert.equal((await POST(payment("pay_tap", "mem_tap"))).status, 200);
    process.env.TAP_COMMUNITY_D1_REQUIRED = "false";
    assert.equal((await POST(signedEvent("membership.deactivated", { id: "mem_website" }))).status, 200);
    assert.deepEqual(lookups, ["mem_website", "mem_website", "mem_website", "mem_website", "mem_unknown",
      "mem_unavailable", "mem_unavailable", "mem_unavailable", "mem_tap"]);
    assert.deepEqual(sourceReads, ["mem_website", "mem_unknown", "mem_unavailable", "mem_tap", "mem_website"]);
    assert.deepEqual(reporting, ["pay_website", "pay_retry", "pay_tap"]);
    assert.deepEqual(fulfillment, [
      { membership: "mem_unknown", active: false, operation: "whop-active" },
      { membership: "mem_tap", active: true, operation: "whop-active" },
      { membership: "mem_website", active: false, operation: "whop-active" },
    ]);
  } finally {
    for (const [name, value] of Object.entries(prior)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  }
});
