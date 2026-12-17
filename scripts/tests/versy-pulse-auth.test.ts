import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import * as auth from "../../lib/versy-pulse-auth";
import { loadTestModule } from "./helpers/load-test-module";
import worker from "../../cloudflare/versy-pulse/worker";

test("the public gateway isolates the dashboard, assets, session and report endpoints", async () => {
  const request = (path:string,method="GET") => worker.fetch(new Request(auth.pulseOrigin+path,{method}),{PULSE_KEY:"test"});
  const login = await request("/");
  const html = await login.text();
  assert.match(html,/Continue with Discord/);
  assert.match(html,/color-scheme: light dark/);
  assert.equal(html.match(/<a /g)?.length,1);
  assert.doesNotMatch(html,/<h1|<p |<script|box-shadow|Product pulse/);
  assert.match(await (await request("/?platform=ios")).text(),/href="\/api\/auth\/discord\?platform=ios"/);
  assert.match(await (await request("/content")).text(),/href="\/api\/auth\/discord\?tool=content"/);
  const retry = await (await request("/login?tool=content&error=denied")).text();
  assert.match(retry,/doesn’t have access/);
  assert.match(retry,/discord\?tool=content/);
  assert.equal((await request("/content/calendar")).status,404);
  assert.match(login.headers.get("cache-control")!,/no-store/);
  assert.equal((await request("/api/analytics/versy-lab")).status,401);
  assert.equal((await request("/api/cron/analytics-refresh")).status,404);
  assert.equal((await request("/api/auth/discord","POST")).status,404);
  assert.equal((await worker.fetch(new Request("https://example.com/"),{PULSE_KEY:"test"})).status,404);
  assert.equal(auth.fromPulse(new Headers({"x-versy-pulse":"wrong"})),false);
});

test("Content studio forwards only its page and allowlisted login destination", async t => {
  const destinations: string[] = [];
  t.mock.method(globalThis, "fetch", async (url:URL) => {
    destinations.push(url.href);
    return new Response("ok");
  });
  const request = (path:string) => worker.fetch(new Request(auth.pulseOrigin+path,{
    headers:{cookie:auth.pulseSession+"=test"},
  }),{PULSE_KEY:"test"});
  await request("/content?next=/other");
  await request("/api/auth/discord?tool=content");
  await request("/api/auth/discord?tool=https://example.com");
  assert.deepEqual(destinations,[
    "https://tap-and-swipe.com/content",
    "https://tap-and-swipe.com/api/versy-pulse/login?tool=content",
    "https://tap-and-swipe.com/api/versy-pulse/login",
  ]);
});

test("Discord verifies browser state, isolates token audiences, and grants only the owner a host-only session", async () => {
  const env = {SESSION_SECRET:"test secret",ADMIN_DISCORD_ID:"owner",DISCORD_CLIENT_ID:"app",DISCORD_CLIENT_SECRET:"test"};
  const scoped = loadTestModule<typeof auth>("lib/versy-pulse-auth.ts",{
    "./analytics-access":{getAnalyticsAccess:(id:string)=>({canManage:id==="owner"})},
  },env);
  let discordId = "stranger", calls = 0;
  const {GET} = loadTestModule<typeof import("../../app/api/versy-pulse/[action]/route")>("app/api/versy-pulse/[action]/route.ts",{
    "@/lib/versy-pulse-auth":{...scoped,fromPulse:(headers: Headers)=>headers.get("x-versy-pulse")==="test"},
    "@/lib/discord":{exchangeCode:async (_:string,url:string)=>{calls++;assert.equal(url,auth.pulseCallback);return {access_token:"test"};},
      getUser:async()=>({id:discordId})},
  },env);
  const call = (action:string,query:string,cookie="",key="test") => GET(new NextRequest("https://tap-and-swipe.com/api/versy-pulse/"+action+query,
    {headers:{cookie,"x-versy-pulse":key}}),{params:Promise.resolve({action})});
  assert.equal((await call("login","","","bad")).status,404);
  const result = await call("login","?platform=ios");
  const url = new URL(result.headers.get("location")!);
  assert.equal(url.searchParams.get("scope"),"identify");
  assert.equal(url.searchParams.get("redirect_uri"),auth.pulseCallback);
  const state = url.searchParams.get("state")!;
  assert.equal(await scoped.readPulseToken("session",state),null);
  const query = "?code=test&state="+state;
  assert.equal((await call("callback",query)).headers.get("location"),auth.pulseOrigin+"/login?error=expired");
  assert.equal(calls,0);
  const cookie = auth.pulseState+"="+state;
  assert.equal((await call("callback",query,cookie)).headers.get("location"),auth.pulseOrigin+"/login?error=denied");
  discordId = "owner";
  const signedIn = await call("callback",query,cookie);
  assert.equal(signedIn.headers.get("location"),auth.pulseOrigin+"/?platform=ios");
  const session = signedIn.cookies.get(auth.pulseSession)!;
  assert.equal(session.domain,undefined);
  assert.ok(session.httpOnly && session.secure && session.sameSite==="lax");
  assert.equal(await scoped.readPulseToken("session",session.value),"owner");
  assert.equal(await scoped.readPulseToken("state",session.value),null);

  for (const [tool, path] of [["content","/content"],["https://example.com","/"]]) {
    const start = await call("login","?tool="+tool);
    const token = new URL(start.headers.get("location")!).searchParams.get("state")!;
    const response = await call("callback","?code=test&state="+token,auth.pulseState+"="+token);
    assert.equal(response.headers.get("location"),auth.pulseOrigin+path);
  }
});
