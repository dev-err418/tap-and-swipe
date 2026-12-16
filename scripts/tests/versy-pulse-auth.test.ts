import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import * as auth from "../../lib/versy-pulse-auth";
import { loadTestModule } from "./helpers/load-test-module";
import worker from "../../cloudflare/versy-pulse/worker";

test("the public gateway isolates the dashboard, assets, session and report endpoints", async () => {
  const request = (path:string,method="GET") => worker.fetch(new Request(auth.pulseOrigin+path,{method}),{PULSE_KEY:"test"});
  const login = await request("/");
  assert.match(await login.text(),/Continue with Discord/);
  assert.match(login.headers.get("cache-control")!,/no-store/);
  assert.equal((await request("/api/analytics/versy-lab")).status,401);
  assert.equal((await request("/api/cron/analytics-refresh")).status,404);
  assert.equal((await request("/api/auth/discord","POST")).status,404);
  assert.equal((await worker.fetch(new Request("https://example.com/"),{PULSE_KEY:"test"})).status,404);
  assert.equal(auth.fromPulse(new Headers({"x-versy-pulse":"wrong"})),false);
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
});
