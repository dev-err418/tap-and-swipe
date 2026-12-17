import assert from "node:assert/strict";
import { test } from "node:test";
import { deactivateAsoLicensesByWhop, generateAsoLicense, generateAsoLicenseWhop, legacyAsoPool } from "../../lib/aso-db";
import { callTapAso } from "../../lib/aso-d1-bridge";
import { sendLicenseKeyEmailOnce } from "../../lib/aso-email";

const env = {
  TAP_ASO_D1_ENABLED: "true",
  TAP_ASO_D1_ORIGIN: "https://bridge.example.invalid",
  TAP_ASO_D1_SECRET: "synthetic-bridge-key",
  APPSPRINT_PLUNK_API_URL: "https://mail.example.invalid",
  APPSPRINT_PLUNK_API_KEY: "synthetic-mail-key",
};

function fixture(mock: typeof globalThis.fetch) {
  const previous = {...process.env};
  const fetch = globalThis.fetch;
  Object.assign(process.env,env);
  globalThis.fetch = mock;
  return () => {
    globalThis.fetch = fetch;
    for (const name of Object.keys(env)) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  };
}

test("paid license paths send only named bridge requests and D1 failures never query legacy PG",async () => {
  const seen: unknown[] = [];
  const done = fixture(async (input,init) => {
    assert.equal(String(input),"https://bridge.example.invalid/internal/tap/aso/v1");
    assert.equal(new Headers(init?.headers).get("x-tap-aso-secret"),env.TAP_ASO_D1_SECRET);
    assert.equal(init?.redirect,"error");
    const request = JSON.parse(String(init?.body));
    seen.push(request);
    if (request.operation === "whop-active") return new Response(null,{status:503});
    return Response.json({result:{key:"ASO-1111-2222-3333-4444",isNew:true}});
  });
  try {
    await generateAsoLicense("buyer@example.invalid","customer","solo");
    await generateAsoLicenseWhop("buyer@example.invalid","membership","pro","https://example.invalid");
    await assert.rejects(deactivateAsoLicensesByWhop("membership"),/whop-active failed with status 503/);
    assert.throws(legacyAsoPool,/Legacy ASO storage is disabled/);
    assert.deepEqual(seen,[
      {operation:"stripe-provision",email:"buyer@example.invalid",customer:"customer",plan:"solo"},
      {operation:"whop-provision",email:"buyer@example.invalid",membership:"membership",plan:"pro",manageUrl:"https://example.invalid"},
      {operation:"whop-active",membership:"membership",active:false},
    ]);
  } finally { done(); }
});

test("the Node mail flow keeps its claim owner and skips provider delivery after the sent receipt",async () => {
  const calls: string[] = [];
  let claimOwner: string | null = null;
  let finished = false;
  const done = fixture(async (input,init) => {
    const body = JSON.parse(String(init?.body));
    if (String(input)==="https://mail.example.invalid/v1/send") {
      assert.equal(body.to,"buyer@example.invalid");
      calls.push("send");
      return Response.json({success:true});
    }
    assert.equal(String(input),"https://bridge.example.invalid/internal/tap/aso/v1");
    calls.push(body.operation);
    if (body.operation === "mail-claim") {
      if (finished) return Response.json({result:"already_sent"});
      claimOwner = body.owner;
      return Response.json({result:"claimed"});
    }
    assert.equal(body.operation,"mail-finish");
    assert.equal(body.owner,claimOwner);
    assert.equal(body.sent,true);
    finished = true;
    return Response.json({result:true});
  });
  try {
    const send = (isNew: boolean) => sendLicenseKeyEmailOnce("buyer@example.invalid","ASO-TEST","aso",undefined,isNew);
    assert.equal(await send(true),true);
    assert.equal(await send(false),false);
    assert.deepEqual(calls,["mail-claim","send","mail-finish","mail-claim"]);
  } finally { done(); }
});

test("the client rejects malformed replies and refuses an origin with another path",async () => {
  const done = fixture(async () => Response.json({result:{key:"only-half-of-the-reply"}}));
  try {
    await assert.rejects(callTapAso("stripe-provision",{email:"x",customer:"x",plan:"pro"}),/invalid response/);
    process.env.TAP_ASO_D1_ORIGIN = "https://bridge.example.invalid/wrong";
    await assert.rejects(callTapAso("feedback-list",{}),/origin is invalid/);
  } finally { done(); }
});
