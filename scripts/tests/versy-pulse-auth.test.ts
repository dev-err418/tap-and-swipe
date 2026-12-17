import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { SignJWT } from "jose";
import * as auth from "../../lib/versy-pulse-auth";
import { loadTestModule } from "./helpers/load-test-module";
import worker from "../../cloudflare/versy-pulse/proxy";
import { signIn } from "../../cloudflare/versy-pulse/signin";
import { GET } from "../../app/api/versy-pulse/[action]/route";

test("Analytics offers only a passkey, with no public enrollment", async () => {
  const login = signIn("/");
  const html = await login.text();
  assert.match(html, /Sign in with passkey/);
  assert.doesNotMatch(html, /Discord|Browser ID/);
  assert.ok(login.headers.get("content-security-policy")?.includes("frame-ancestors 'none'"));
  assert.match(login.headers.get("cache-control")!, /no-store/);
  assert.equal(auth.fromPulse(new Headers({ "x-versy-pulse": "wrong" })), false);
  assert.equal(GET().status, 404);
  for (const path of [
    "/",
    "/api/auth/discord",
    "/api/auth/discord/callback",
    "/api/analytics/meta-ads",
    "/api/analytics/versy-lab",
    "/content/calendar",
    "/api/cron/analytics-refresh",
  ]) {
    const response = await worker.fetch(
      new Request(auth.pulseOrigin + path, { headers: { cookie: auth.pulseSession + "=unverified" } }),
      { PULSE_KEY: "test" },
    );
    assert.ok([401, 404].includes(response.status));
  }
});

test("only the Versy icon is public and the asset request never forwards cookies or gateway credentials", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    calls++;
    assert.equal(url.href, "https://tap-and-swipe.com/community-icons/versy.png");
    assert.deepEqual(init.headers, {});
    return new Response("icon", { headers: { "Content-Type": "image/png" } });
  });
  const request = (path: string) =>
    worker.fetch(
      new Request(auth.pulseOrigin + path, {
        headers: { cookie: auth.pulseSession + "=test" },
      }),
      { PULSE_KEY: "test" },
    );
  for (const path of ["/community-icons/versy.png", "/favicon.ico?platform=ios"]) {
    assert.equal((await request(path)).headers.get("content-type"), "image/png");
  }
  assert.equal((await request("/community-icons/other.png")).status, 404);
  assert.equal(calls, 2);
});

test("Dashboard tools forward only allowlisted paths and parameters", async (t) => {
  const destinations: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: URL) => {
    destinations.push(url.href);
    return new Response("ok");
  });
  const request = (path: string) =>
    worker.fetch(
      new Request(auth.pulseOrigin + path, {
        headers: { cookie: auth.pulseSession + "=test" },
      }),
      { PULSE_KEY: "test" },
      "verified",
    );
  await request("/meta-ads?next=/other");
  await request("/api/analytics/meta-ads?refresh=1&source=sql");
  await request("/reel-radar?next=/other");
  await request("/content?next=/other");
  assert.deepEqual(destinations, [
    "https://tap-and-swipe.com/meta-ads",
    "https://tap-and-swipe.com/api/analytics/meta-ads?refresh=1",
    "https://tap-and-swipe.com/reel-radar",
    "https://tap-and-swipe.com/content",
  ]);
});

test("Origin accepts only the owner with a gateway-issued passkey session", async () => {
  const env = { SESSION_SECRET: "fixture", ADMIN_DISCORD_ID: "owner" };
  const scoped = loadTestModule<typeof auth>(
    "lib/versy-pulse-auth.ts",
    {
      "./analytics-access": { getAnalyticsAccess: (id: string) => ({ canManage: id === "owner" }) },
    },
    env,
  );
  const key = createHmac("sha256", env.SESSION_SECRET).update(auth.pulseOrigin).digest();
  const jwt = (claims: Record<string, unknown>, aud = "session") =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(auth.pulseOrigin)
      .setSubject("owner")
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime("1h")
      .sign(key);
  const claims = { amr: ["webauthn"], credential: "id" };
  assert.equal(await scoped.readPulseToken(await jwt({})), null);
  assert.equal(await scoped.readPulseToken(await jwt(claims, "passkey-login")), null);
  assert.equal(await scoped.readPulseToken(await jwt(claims)), "owner");
  assert.equal(scoped.pulseAccess("stranger"), null);
  assert.ok(scoped.pulseAccess("owner"));
});
