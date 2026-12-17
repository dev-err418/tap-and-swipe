import { OAuthProvider, type OAuthHelpers, type OAuthResourceContext } from "@cloudflare/workers-oauth-provider";
import type { ExecutionContext, KVNamespace, Response as WorkerResponse } from "@cloudflare/workers-types";
import {
  type BridgeEnvironment, configuredOwner, digest, object, parseSubscription, readBridge, reviewEvent, reviewState,
} from "./versy-dot-events";

const origin = "https://versy-analytics-dot.glowdaily.app";
const resource = `${origin}/mcp`;
const scope = "versy:read";
const authorizePath = "/oauth/authorize";
const clientId = "https://chatgpt.com/oauth/client.json";
const redirectUri = "https://chatgpt.com/connector_platform_oauth_redirect";
const challenge = `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp", scope="${scope}"`;
const protocolVersion = "2026-07-28";
const oldVersions = new Set(["2025-03-26", "2025-06-18", "2025-11-25"]);
const serverInfo = { name: "versy-analytics", title: "Versy Analytics", version: "1.0.0" };
const capabilities = { tools: {}, events: {} };

export type VersyDotEnvironment = BridgeEnvironment & { OAUTH_KV: KVNamespace; OAUTH_PROVIDER: OAuthHelpers };

const text = (description: string, extra?: object) => ({ type: "string", description, ...extra });
const schema = (properties: object, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const startDate = text("First included date in YYYY-MM-DD.");
const endDate = text("Exclusive end date in YYYY-MM-DD. Maximum range is 90 days.");
const platform = text("Versy application platform.", { enum: ["ios", "android"] });
const checkId = text("check_id from the due event. Omit to read the complete active plan.");
const tools = [{
  name: "read_versy_review_plan", title: "Read Versy analytics review dates",
  description: "Read the current decision and upcoming checks from the private Versy Analytics page's server data. Pass the event's check_id to retrieve its context.",
  inputSchema: schema({ check_id: checkId }),
}, {
  name: "read_versy_analytics_report", title: "Read a Versy analytics report",
  description: "Read the same aggregate data used by the Versy dashboard, including native experiments, journeys, price and note splits, paywalls, widget guide, product engagement, release tests, and acquisition ROAS. Release, widget guide, paywall placements and archived release checks are iOS-only and use their own reporting windows.",
  inputSchema: schema({
    report: text("Choose one report.", { enum: ["overview", "experiments", "onboarding_tests", "product", "roas", "paywall_placements", "release_tests", "widget_guide", "archived_release_tests"] }),
    platform, period: text("Dashboard period.", { enum: ["day", "yesterday", "3days", "week", "month", "all"] }),
  }, ["report", "platform", "period"]),
}, {
  name: "read_versy_note_cohorts", title: "Read note-test cohorts by install country",
  description: "Query production Superwall for iOS randomized note exposures, grouped by saved flow, allocation, arm, and install country (Spain, France, other, unknown). Use eligible_48h for funnel metrics and eligible_d8 for revenue and paid conversion. Keep the 2:1 French restart separate from the 50/50 and legacy tests.",
  inputSchema: schema({ from: startDate, to: endDate }, ["from", "to"]),
}, {
  name: "query_versy_superwall", title: "Compose a Versy Superwall query",
  description: "Build a read-only aggregate query for the selected Versy app against live Superwall. Choose the dataset, date range, dimensions and optional country filter. The subscriptions view deduplicates App Store or Google Play billing events. Country is the source's country field.",
  inputSchema: schema({
    platform, view: text("Superwall data view.", { enum: ["installs", "paywall_opens", "subscriptions"] }),
    from: startDate, to: endDate, country: text("Optional ISO country code, uppercase."),
    group_by: { type: "array", items: text("Dimension.", { enum: ["day", "country", "placement", "product"] }), maxItems: 3, uniqueItems: true },
  }, ["platform", "view", "from", "to", "group_by"]),
}].map(tool => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: false },
  _meta: { securitySchemes: [{ type: "oauth2", scopes: [scope] }] } }));

function asWorker(response: Response) {
  return response as unknown as WorkerResponse;
}

function opaqueError(message: string, status = 400) {
  return asWorker(new Response(message, { status, headers: { "cache-control": "no-store" } }));
}

function toolOutput(value: unknown, error = false) {
  return { content: [{ type: "text", text: error ? String(value) : JSON.stringify(value) }], ...(error && { isError: true }) };
}

async function callTool(name: unknown, args: Record<string, unknown>, env: BridgeEnvironment) {
  try {
    switch (name) {
      case "read_versy_review_plan": {
        const plan = object(await readBridge(env, { kind: "plan" }));
        const state = reviewState(env);
        if (env.VERSY_REVIEW_BRIEF && state && Array.isArray(plan?.checks)) {
          const response = await state.fetch("https://versy-dot.internal/watch", {
            method: "POST", body: JSON.stringify({ owner: configuredOwner(env), checkId: args.check_id }),
          });
          if (response.ok) {
            const extra = await response.json<{ checks: unknown[]; monitor?: unknown }>();
            plan.checks.push(...extra.checks);
            plan.monitor = extra.monitor;
          }
        }
        if (typeof args.check_id === "string") {
          const check = (plan?.checks as unknown[] | undefined)?.find(value => object(value)?.id === args.check_id);
          return check ? toolOutput({ currentDecision: plan?.currentDecision, check }) : toolOutput("No current check has that ID.", true);
        }
        return toolOutput(plan);
      }
      case "read_versy_analytics_report": return toolOutput(await readBridge(env, { ...args, kind: "report" }));
      case "read_versy_note_cohorts": return toolOutput(await readBridge(env, { ...args, kind: "note" }));
      case "query_versy_superwall": return toolOutput(await readBridge(env, { ...args, kind: "query" }));
      default: return toolOutput("Unknown Versy Analytics tool.", true);
    }
  } catch (error) {
    return toolOutput(error instanceof Error ? error.message : "Versy analytics is unavailable.", true);
  }
}

async function mcp(request: Request, env: VersyDotEnvironment, context: ExecutionContext) {
  const auth = context as unknown as OAuthResourceContext<{ owner: string }>;
  const owner = configuredOwner(env);
  if (!owner || auth.props?.owner !== owner || !auth.auth?.scope.includes(scope) || auth.auth.audience !== resource) {
    return asWorker(new Response(null, { status: 401, headers: { "WWW-Authenticate": challenge, "Cache-Control": "no-store" } }));
  }
  if (request.method !== "POST") return asWorker(new Response(null, { status: 405, headers: { Allow: "POST" } }));
  const requestOrigin = request.headers.get("origin");
  if (requestOrigin && requestOrigin !== "https://chatgpt.com") return opaqueError("Forbidden", 403);
  const raw = await request.text();
  if (raw.length > 65_536) return opaqueError("Request too large", 413);
  let rpc: Record<string, unknown> | undefined;
  try { rpc = object(JSON.parse(raw)); } catch { /* Handled below. */ }
  const id = typeof rpc?.id === "string" || typeof rpc?.id === "number" ? rpc.id : null;
  const reply = (data: object) => asWorker(Response.json({ jsonrpc: "2.0", id, ...data }, { headers: { "cache-control": "no-store" } }));
  const error = (code: number, message: string, data?: unknown) => reply({ error: { code, message, data } });
  if (rpc?.jsonrpc !== "2.0" || typeof rpc.method !== "string") return error(-32600, "Invalid request");
  if (rpc.id === undefined) return asWorker(new Response(null, { status: 202 }));
  const params = object(rpc.params) ?? {};
  const modern = request.headers.get("mcp-protocol-version") === protocolVersion || rpc.method === "server/discover" ||
    object(params._meta)?.["io.modelcontextprotocol/protocolVersion"] === protocolVersion;
  const success = (result: object) => reply({ result: modern ? { resultType: "complete", ...result } : result });

  switch (rpc.method) {
    case "initialize":
      return success({ protocolVersion: typeof params.protocolVersion === "string" && oldVersions.has(params.protocolVersion)
        ? params.protocolVersion : "2025-11-25", capabilities, serverInfo });
    case "server/discover": return success({ supportedVersions: [protocolVersion], capabilities, serverInfo });
    case "ping": return success({});
    case "tools/list": return success({ tools });
    case "tools/call":
      if (!tools.some(tool => tool.name === params.name)) return error(-32602, "Unknown tool");
      return success(await callTool(params.name, object(params.arguments) ?? {}, env));
    case "events/list": return success({ events: [{
      name: reviewEvent, description: "An active Versy analytics check reached its review deadline.",
      delivery: ["webhook"], inputSchema: schema({}), payloadSchema: schema({ check_id: checkId }, ["check_id"]),
    }] });
    case "events/subscribe":
    case "events/unsubscribe": {
      const subscribe = rpc.method === "events/subscribe";
      const subscription = await parseSubscription(params, owner, subscribe);
      const state = reviewState(env);
      if (!subscription) return error(-32602, "Invalid review subscription or webhook");
      if (!state) return error(-32603, "Review scheduler is not configured");
      const response = await state.fetch(`https://versy-dot.internal/${subscribe ? "subscribe" : "unsubscribe"}`, {
        method: "POST", body: JSON.stringify(subscription),
      });
      const result = await response.json<object>();
      if (response.status === 422) return error(-32015, "Callback verification failed", result);
      if (response.status === 409) return error(-32602, "Stop the previous Versy Analytics task first.");
      if (!response.ok) return error(-32603, "Review scheduler unavailable");
      return success(result);
    }
    default: return error(-32601, "Unknown method");
  }
}

const provider = new OAuthProvider<VersyDotEnvironment>({
  apiRoute: "/mcp",
  apiHandler: { fetch: mcp },
  authorizeEndpoint: authorizePath,
  tokenEndpoint: "/oauth/token",
  scopesSupported: [scope, "offline_access"],
  requiredScopes: [scope],
  clientIdMetadataDocumentEnabled: true,
  refreshTokenTTL: 90 * 86_400,
  refreshTokenIdleTTL: 90 * 86_400,
  resourceMetadata: { resource, authorization_servers: [origin] },
  defaultHandler: { async fetch(request: Request, env: VersyDotEnvironment) {
    const url = new URL(request.url);
    const owner = configuredOwner(env);
    if (!owner || url.pathname !== authorizePath) return opaqueError("Not found", 404);
    const helper = env.OAUTH_PROVIDER;
    try {
      if (request.method === "GET") {
        if (url.searchParams.get("client_id") !== clientId || url.searchParams.get("redirect_uri") !== redirectUri) {
          return opaqueError("Connect from the private Versy Analytics plugin in ChatGPT.");
        }
        const auth = await helper.parseAuthRequest(request);
        if (auth.clientId !== clientId || auth.redirectUri !== redirectUri || auth.codeChallengeMethod !== "S256" ||
            !auth.scope.includes(scope) || auth.scope.some(value => value !== scope && value !== "offline_access")) {
          return opaqueError("Invalid Versy Analytics authorization request.");
        }
        const consent = await helper.beginConsent(auth);
        const handle = consent.handle.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`);
        consent.headers.set("content-type", "text/html; charset=utf-8");
        consent.headers.set("cache-control", "no-store");
        // Chromium also checks the destination of the 303 after the consent POST.
        consent.headers.set("content-security-policy", `default-src 'none'; form-action 'self' ${redirectUri}; frame-ancestors 'none'`);
        consent.headers.set("referrer-policy", "same-origin");
        return asWorker(new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Connect Versy Analytics</title><main>
          <h1>Connect Versy Analytics to ChatGPT</h1>
          <p>Allow ChatGPT to read Versy analytics, query supported Superwall datasets, and receive review deadline events.</p>
          <form method="post" action="${authorizePath}">
          <input type="hidden" name="handle" value="${handle}">
          <p><label>Connection code <input type="password" name="code" autocomplete="off" maxlength="43"></label></p>
          <button name="decision" value="allow">Connect</button> <button name="decision" value="deny" formnovalidate>Cancel</button>
          </form></main></html>`, { headers: consent.headers as unknown as Headers }));
      }
      if (request.method !== "POST") return opaqueError("Method not allowed", 405);
      const requestOrigin = request.headers.get("origin");
      if ((requestOrigin && requestOrigin !== "null" && requestOrigin !== origin) ||
          request.headers.get("sec-fetch-site") === "cross-site" ||
          !request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
        return opaqueError("Open the Versy Analytics authorization page again.", 403);
      }
      const form = await request.formData();
      const handle = String(form.get("handle") ?? "");
      const decision = form.get("decision");
      if (decision === "deny") {
        const denied = await helper.denyConsent(request, handle);
        return asWorker(new Response(null, { status: 303, headers: denied.headers as unknown as Headers }));
      }
      const code = String(form.get("code") ?? "").trim();
      if (decision !== "allow" || !/^[\w-]{43}$/.test(code) || await digest(code) !== owner) {
        return opaqueError("Incorrect connection code.", 403);
      }
      const consent = await helper.approveConsent(request, handle);
      const { redirectTo } = await helper.completeAuthorization({
        request: consent.request, userId: "versy-analytics-owner", metadata: { label: "Versy Analytics" },
        scope: consent.request.scope, props: { owner },
      });
      consent.headers.set("location", redirectTo);
      consent.headers.set("cache-control", "no-store");
      return asWorker(new Response(null, { status: 303, headers: consent.headers as unknown as Headers }));
    } catch {
      return opaqueError("Start a fresh connection from the Versy Analytics plugin in ChatGPT.", 400);
    }
  } },
});

export function serveVersyDot(request: Request, env: VersyDotEnvironment, context: ExecutionContext) {
  if (new URL(request.url).origin !== origin || !configuredOwner(env)) return opaqueError("Not found", 404);
  return provider.fetch(request, env, context);
}
