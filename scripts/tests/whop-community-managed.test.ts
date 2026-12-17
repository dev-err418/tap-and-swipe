import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import https from "node:https";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { Pool } from "pg";
import {
  hasAppSprintCheckout, hasCommunityCourseAccess, isAppSprintManagedMembership,
  resolveCommunityCourseAccess, isNewAppSprintCommunityMembership,
} from "../../lib/community-managed-access";

test("the direct purchase cutover delegates only new memberships on exact approved plans", () => {
  process.env.COMMUNITY_LAUNCH_AT = "2026-11-14T10:00:00Z";
  process.env.COMMUNITY_DIRECT_PLAN_IDS = "plan_new";
  try {
    assert.equal(isNewAppSprintCommunityMembership({ created_at: "2026-11-14T11:00:00Z", plan_id: "plan_new" }), true);
    assert.equal(isNewAppSprintCommunityMembership({ created_at: "2026-11-13T11:00:00Z", plan_id: "plan_new" }), false);
    assert.equal(isNewAppSprintCommunityMembership({ created_at: "2026-11-14T11:00:00Z", plan_id: "plan_other" }), false);
  } finally {
    delete process.env.COMMUNITY_LAUNCH_AT;
    delete process.env.COMMUNITY_DIRECT_PLAN_IDS;
  }
});

test("only checkout metadata with the full AppSprint proof delegates fulfillment", () => {
  assert.equal(hasAppSprintCheckout({ metadata: { community_checkout_id: "id" } }), false);
  assert.equal(hasAppSprintCheckout(null, { metadata: {
    community_checkout_id: "id", community_checkout_hash: "hash", community_checkout_signature: "signature",
  } }), true);
});

test("a new website member can enter the course with the linked Discord account", () => {
  const user = { discordId: "123", subscriptionStatus: null };
  assert.equal(resolveCommunityCourseAccess(user, [{ id: "mem_new", discord_user_id: "123", active: true }]), true);
  assert.equal(resolveCommunityCourseAccess(user, [{ id: "mem_new", discord_user_id: "456", active: true }]), false);
  assert.equal(resolveCommunityCourseAccess(user, [{ id: "mem_new", discord_user_id: "123", active: false }]), false);
});

test("expiry revokes migrated course access while separate legacy paid access is preserved", () => {
  const user = { discordId: "123", whopMembershipId: "mem_old", subscriptionStatus: "active" };
  assert.equal(resolveCommunityCourseAccess(user, [{ id: "mem_old", discord_user_id: "123", active: false }]), false);
  assert.equal(resolveCommunityCourseAccess(user, [{ id: "mem_other", discord_user_id: "123", active: false }]), true);
});

test("required Community D1 rejects a missing bridge without falling back to legacy access", async (t) => {
  const names = ["TAP_COMMUNITY_D1_REQUIRED", "LEGACY_COMMUNITY_ACCESS_URL",
    "LEGACY_COMMUNITY_ACCESS_SECRET", "COMMUNITY_DATABASE_URL"] as const;
  const previous = names.map(name => process.env[name]);
  const legacyQuery = t.mock.method(Pool.prototype, "query", () => {
    throw new Error("Attempted a legacy Community query");
  });
  const bridgeRequest = t.mock.method(https, "request", () => {
    throw new Error("Attempted an unconfigured bridge request");
  });
  const user = { discordId: "123", whopMembershipId: "mem_managed", subscriptionStatus: "active" };
  try {
    process.env.TAP_COMMUNITY_D1_REQUIRED = "true";
    process.env.COMMUNITY_DATABASE_URL = "postgresql://test@example.invalid/community";
    delete process.env.LEGACY_COMMUNITY_ACCESS_URL;
    delete process.env.LEGACY_COMMUNITY_ACCESS_SECRET;

    await assert.rejects(hasCommunityCourseAccess(user), /Community access bridge is not configured/);
    await assert.rejects(isAppSprintManagedMembership("mem_managed"), /Community access bridge is not configured/);
    delete process.env.COMMUNITY_DATABASE_URL;
    await assert.rejects(hasCommunityCourseAccess(user), /Community access bridge is not configured/);
    assert.equal(await hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: "active" }), true);
    assert.equal(await hasCommunityCourseAccess({ discordId: null, subscriptionStatus: null }), false);
    assert.equal(legacyQuery.mock.callCount(), 0);
    assert.equal(bridgeRequest.mock.callCount(), 0);

    delete process.env.TAP_COMMUNITY_D1_REQUIRED;
    assert.equal(await hasCommunityCourseAccess(user), true);
    assert.equal(await isAppSprintManagedMembership("mem_managed"), false);
  } finally {
    names.forEach((name, i) => {
      if (previous[i] === undefined) delete process.env[name];
      else process.env[name] = previous[i];
    });
  }
});

test("course access skips lookups only when the ledger cannot affect the decision", async (t) => {
  const endpoint = process.env.LEGACY_COMMUNITY_ACCESS_URL;
  const secret = process.env.LEGACY_COMMUNITY_ACCESS_SECRET;
  const required = process.env.TAP_COMMUNITY_D1_REQUIRED;
  process.env.LEGACY_COMMUNITY_ACCESS_URL = "https://example.invalid/course";
  process.env.LEGACY_COMMUNITY_ACCESS_SECRET = "test";
  process.env.TAP_COMMUNITY_D1_REQUIRED = "true";
  const requests: unknown[] = [];
  let responseStatus = 200;
  const requestStub = (url: URL, options: {
    method: string;
    headers: Record<string, string | number>;
    agent: { options: { keepAlive: boolean } };
  }, reply: (response: PassThrough & { statusCode: number }) => void) => {
    assert.equal(url.href, "https://example.invalid/course");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer test");
    assert.equal(options.agent.options.keepAlive, true);
    const request = new EventEmitter();
    return Object.assign(request, { end(body: string) {
      assert.equal(options.headers["Content-Length"], Buffer.byteLength(body));
      requests.push(JSON.parse(body));
      const response = Object.assign(new PassThrough(), { statusCode: responseStatus });
      reply(response);
      response.end('{"allowed":false}');
    } });
  };
  const transport = t.mock.method(https, "request", requestStub as unknown as typeof https.request);
  try {
    assert.equal(await hasCommunityCourseAccess({ discordId: null, subscriptionStatus: null }), false);
    assert.equal(await hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: "active" }), true);
    assert.equal(await hasCommunityCourseAccess({ discordId: null, subscriptionStatus: "active" }), true);
    assert.equal(transport.mock.callCount(), 0);

    assert.equal(await hasCommunityCourseAccess({
      discordId: null, whopMembershipId: "mem_owned", subscriptionStatus: "active",
    }), false);
    assert.equal(await hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: null }), false);
    assert.equal(await isAppSprintManagedMembership("mem_owned"), false);
    assert.deepEqual(requests, [
      { operation: "course", discordId: null, membershipId: "mem_owned", storedActive: true },
      { operation: "course", discordId: "123", membershipId: null, storedActive: false },
      { operation: "managed", membershipId: "mem_owned" },
    ]);
    responseStatus = 302;
    await assert.rejects(hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: null }), /HTTP 302/);
    assert.equal(transport.mock.callCount(), 4);
  } finally {
    if (endpoint === undefined) delete process.env.LEGACY_COMMUNITY_ACCESS_URL;
    else process.env.LEGACY_COMMUNITY_ACCESS_URL = endpoint;
    if (secret === undefined) delete process.env.LEGACY_COMMUNITY_ACCESS_SECRET;
    else process.env.LEGACY_COMMUNITY_ACCESS_SECRET = secret;
    if (required === undefined) delete process.env.TAP_COMMUNITY_D1_REQUIRED;
    else process.env.TAP_COMMUNITY_D1_REQUIRED = required;
  }
});

test("the bridge repeats a slow read once, lets both sockets finish, and tolerates a failed optional read", { timeout: 1000 }, async (t) => {
  const endpoint = process.env.LEGACY_COMMUNITY_ACCESS_URL;
  const secret = process.env.LEGACY_COMMUNITY_ACCESS_SECRET;
  process.env.LEGACY_COMMUNITY_ACCESS_URL = "https://example.invalid/course";
  process.env.LEGACY_COMMUNITY_ACCESS_SECRET = "test";
  const sent: { body: string; signal: AbortSignal }[] = [];
  let firstReply: ((response: PassThrough & { statusCode: number }) => void) | undefined;
  let duplicateStatus = 200;
  function respond(reply: (response: PassThrough & { statusCode: number }) => void, statusCode: number) {
    const response = Object.assign(new PassThrough(), { statusCode });
    reply(response);
    response.end('{"allowed":false}');
  }
  const requestStub = (_url: URL, options: { signal: AbortSignal },
    reply: (response: PassThrough & { statusCode: number }) => void) => {
    const request = new EventEmitter();
    return Object.assign(request, { end(body: string) {
      sent.push({ body, signal: options.signal });
      if (sent.length === 1) {
        firstReply = reply;
        return;
      }
      respond(reply, duplicateStatus);
      if (duplicateStatus !== 200 && firstReply) setImmediate(respond, firstReply, 200);
    } });
  };
  t.mock.method(https, "request", requestStub as unknown as typeof https.request);
  try {
    assert.equal(await hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: null }), false);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].body, sent[1].body);
    assert.equal(sent[0].signal, sent[1].signal);
    assert.equal(sent[0].signal.aborted, false);
    assert.equal(sent[1].signal.aborted, false);
    assert.ok(firstReply);
    respond(firstReply, 200);
    await new Promise<void>((resolve) => setImmediate(resolve));

    duplicateStatus = 503;
    sent.length = 0;
    assert.equal(await hasCommunityCourseAccess({ discordId: "123", subscriptionStatus: null }), false);
    assert.equal(sent.length, 2);
    assert.equal(sent[0].signal.aborted, false);
    assert.equal(sent[1].signal.aborted, false);
  } finally {
    if (endpoint === undefined) delete process.env.LEGACY_COMMUNITY_ACCESS_URL;
    else process.env.LEGACY_COMMUNITY_ACCESS_URL = endpoint;
    if (secret === undefined) delete process.env.LEGACY_COMMUNITY_ACCESS_SECRET;
    else process.env.LEGACY_COMMUNITY_ACCESS_SECRET = secret;
  }
});
