import { createRequire } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign, randomBytes, createHash } from "node:crypto";
import { isoCBOR } from "versy-webauthn/helpers";
import { jwtVerify, SignJWT } from "jose";
const require = createRequire(import.meta.url);
const gateway = require("../../cloudflare/versy-pulse/worker.ts").default;
const collector = require("../../cloudflare/reel-radar/worker.ts").default;
const site = "https://analytics.versyapp.com";
function fixture(sql, t) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync("cloudflare/" + sql, "utf8"));
  t.after(() => db.close());
  const prepare = (sql) => {
    const stmt = db.prepare(sql);
    let params = [];
    return {
      bind(...args) {
        params = args;
        return this;
      },
      first(name) {
        const row = stmt.get(...params);
        return name ? row?.[name] : row;
      },
      all() {
        return { results: stmt.all(...params) };
      },
      run() {
        return { meta: stmt.run(...params) };
      },
    };
  };
  return {
    db,
    prepare,
    batch(queries) {
      db.exec("BEGIN");
      try {
        const results = queries.map((q) => q.run());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
const enc = (b) => Buffer.from(b).toString("base64url");
const hash = (b) => createHash("sha256").update(b).digest();
const firstCookie = (r) => r.headers.getSetCookie()[0].split(";")[0];
test("Passkeys require paired browser, verified signature and origin acceptance for initial activation", async (t) => {
  const AUTH = fixture("versy-pulse/auth.sql", t);
  const { db } = AUTH;

  const secret = randomBytes(32);
  const env = { AUTH, PULSE_KEY: "test", PULSE_SIGNING_KEY: enc(secret), PULSE_OWNER: "owner" };
  const get = (path, cookie = "") => gateway.fetch(new Request(site + path, { headers: { cookie } }), env);
  const post = (path, cookie, body = {}, origin = site) =>
    gateway.fetch(
      new Request(site + "/passkey/" + path, {
        method: "POST",
        headers: { cookie, origin, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      env,
    );
  const setup = await get("/passkey/setup"),
    browser = firstCookie(setup);
  const id = (await setup.text()).match(/<code>([\w-]{24})<\/code>/)[1];
  assert.equal((await post("register/options", browser)).status, 403);
  db.prepare("INSERT INTO pairing VALUES(1,?,unixepoch()+500)").run(id);
  assert.equal((await post("register/options", firstCookie(await get("/passkey/setup")))).status, 403);
  assert.equal((await post("register/options", browser, {}, "https://other.example")).status, 403);
  const reg = await post("register/options", browser);
  const options = await reg.json();
  assert.equal(options.authenticatorSelection.userVerification, "required");
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const cose = isoCBOR.encode(
    new Map([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(jwk.x, "base64url")],
      [-3, Buffer.from(jwk.y, "base64url")],
    ]),
  );
  const raw = randomBytes(32);
  const base = { type: "public-key", id: enc(raw), rawId: enc(raw), clientExtensionResults: {} };
  const rp = hash("analytics.versyapp.com");
  const data = Buffer.concat([rp, Buffer.from([69]), Buffer.alloc(4 + 16), Buffer.from([0, 32]), raw, cose]);
  const att = isoCBOR.encode(
    new Map([
      ["fmt", "none"],
      ["attStmt", new Map()],
      ["authData", data],
    ]),
  );
  const registration = {
    ...base,
    response: {
      clientDataJSON: enc(
        JSON.stringify({ type: "webauthn.create", challenge: options.challenge, origin: site }),
      ),
      attestationObject: enc(att),
    },
  };
  const regCookie = browser + "; " + firstCookie(reg);
  const created = await post("register/verify", regCookie, registration);
  assert.equal(created.status, 200);
  assert.doesNotMatch(created.headers.get("set-cookie"), /pulse-session/);
  assert.equal((await post("register/verify", regCookie, registration)).status, 403);
  let accepted = false;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(String(url), "https://tap-and-swipe.com/analytics");
    const { payload } = await jwtVerify(init.headers.cookie.split("=")[1], secret, {
      issuer: site,
      audience: "session",
    });
    assert.deepEqual(payload.amr, ["webauthn"]);
    return new Response(null, { status: accepted ? 200 : 302 });
  });
  async function login(flags = 5) {
    const opt = await post("login/options", "");
    const { challenge } = await opt.json();
    const client = Buffer.from(JSON.stringify({ challenge, origin: site, type: "webauthn.get" }));
    const authData = Buffer.concat([rp, Buffer.from([flags]), Buffer.alloc(4)]);
    const signature = sign("sha256", Buffer.concat([authData, hash(client)]), privateKey);
    const body = {
      ...base,
      response: { clientDataJSON: enc(client), authenticatorData: enc(authData), signature: enc(signature) },
    };
    return () => post("login/verify", firstCookie(opt), body);
  }
  assert.equal((await (await login(1))()).status, 403);
  assert.equal((await (await login())()).status, 503);
  assert.ok(db.prepare("SELECT slot FROM passkey WHERE activated=0").get());
  accepted = true;
  const signIn = await login();
  const response = await signIn();
  assert.equal(response.status, 200);
  assert.equal((await signIn()).status, 403);
  assert.equal(db.prepare("SELECT slot FROM passkey WHERE activated=0").get(), undefined);
  assert.equal((await get("/api/auth/discord")).status, 404);
  assert.equal((await get("/api/auth/discord/callback")).status, 404);
  const old = await new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(site)
    .setAudience("session")
    .setSubject("owner")
    .setIssuedAt()
    .setJti("legacy")
    .setExpirationTime("1h")
    .sign(secret);
  const html = await (await get("/", "__Host-pulse-session=" + old)).text();
  assert.match(html, /Sign in with passkey/);
  assert.doesNotMatch(html, /Discord/);
  const token = response.headers
    .getSetCookie()
    .find((c) => c.startsWith("__Host-pulse-session="))
    .split(";")[0];
  assert.equal((await get("/", token)).status, 200);
});
test("Cloudflare cron stores counters once per minute, keeps both platform aggregates and never publishes", async (t) => {
  const RADAR = fixture("reel-radar/schema.sql", t);
  const stop = Math.floor(Date.now() / 60000) * 60 - 900;
  const requests = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.redirect, "manual");
    const host = new URL(url).hostname;
    requests.push(host);
    if (host === "graph.facebook.com") {
      assert.equal(init.method, "GET");
      assert.ok(new URL(url).pathname.endsWith("/media"));
      return Response.json({
        data: [
          {
            id: "123",
            media_product_type: "REELS",
            timestamp: new Date(Date.now() - 60000).toISOString(),
            permalink: "https://www.instagram.com/reel/abc/",
            insights: { data: [{ name: "views", values: [{ value: 10500 }] }] },
          },
        ],
      });
    }
    assert.equal(host, "api.superwall.com");
    return Response.json({
      rows: 2,
      data: ["ios", "android"].map((platform) => ({
        country: "FR",
        platform,
        stamp: stop - 120,
        floor_stamp: stop - 166 * 3600,
        stop_stamp: stop,
        installs: 1,
        unknown: 0,
      })),
    });
  });
  for (let i = 0; i < 2; i++)
    await collector.scheduled(null, { RADAR, INSTAGRAM_TOKEN: "test", SUPERWALL_KEY: "test" });
  assert.equal(requests.length, 3);
  assert.deepEqual(JSON.parse(RADAR.db.prepare("SELECT counters FROM frames").get().counters), {
    123: 10500,
  });
  assert.equal(JSON.parse(RADAR.db.prepare("SELECT counts FROM reports").get().counts).length, 2);
  assert.equal(collector.fetch, undefined);
  const { readReports } = require("../../cloudflare/versy-content/reports.ts");
  const report = await readReports(RADAR);
  assert.deepEqual(
    report.counts.map((c) => c.platform),
    ["ios", "android"],
  );
  assert.deepEqual(report.coverage, [[(stop - 166 * 3600) * 1000, stop * 1000]]);
  const studio = require("../../cloudflare/versy-content/worker.ts").default;
  const endpoint = site + "/api/content/installs";
  assert.equal((await studio.fetch(new Request(endpoint), { RADAR })).status, 401);
  const owner = await studio.fetch(new Request(endpoint, { headers: { "x-studio-owner": "1" } }), { RADAR });
  assert.deepEqual(await owner.json(), report);
});

test("Even on the hourly tick the collector stops at 14 days and excludes an unconfigured handle", async (t) => {
  const RADAR = fixture("reel-radar/schema.sql", t);
  const now = Date.parse("2026-12-17T10:00:00Z");
  t.mock.method(Date, "now", () => now);
  const boundary = now - 14 * 86400000;
  RADAR.db.prepare("INSERT INTO reports(slot,start,end,counts) VALUES(1,?,?,?)").run(now - 1, now, "[]");
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.method, "GET");
    assert.equal(Number(new URL(url).searchParams.get("since")), boundary / 1000 + 1);
    return Response.json({
      data: [boundary - 1000, boundary, boundary + 1000, boundary + 2000].map((time, i) => ({
        id: String(i),
        media_product_type: "REELS",
        timestamp: new Date(time).toISOString(),
        permalink:
          "https://www.instagram.com/" + (i === 3 ? "other" : "versy.bible.app") + "/reel/code" + i + "/",
        insights: { data: [{ name: "views", values: [{ value: 100 + i }] }] },
      })),
    });
  });
  await collector.scheduled(null, { RADAR, INSTAGRAM_TOKEN: "test", SUPERWALL_KEY: "test" });
  assert.deepEqual(JSON.parse(RADAR.db.prepare("SELECT counters FROM frames").get().counters), { 2: 102 });
  assert.equal(RADAR.db.prepare("SELECT account FROM reels").get().account, "17841462956655740");
});
