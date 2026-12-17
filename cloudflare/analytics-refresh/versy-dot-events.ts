import { sampleRevenue, watchChecks, watchConfig, type WatchState } from "./versy-watch";
import type { DurableObjectState, DurableObjectNamespace } from "@cloudflare/workers-types";

export const reviewEvent = "versy.analytics.review.due";
const day = 86_400_000;
const encoder = new TextEncoder();

export type BridgeEnvironment = {
  ANALYTICS_ORIGIN: string;
  CRON_SECRET: string;
  VERSY_DOT_CONNECT_SHA256?: string;
  VERSY_REVIEW_BRIEF?: string;
  VERSY_DOT_STATE?: DurableObjectNamespace;
};

type Check = { id: string; checkAt: string };
type Subscription = {
  id: string; owner: string; url: string; secret: string; expires: number; verified: number;
  previousSecret?: string; rotated?: number;
};

export function object(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
}

export function configuredOwner(env: BridgeEnvironment) {
  const digest = env.VERSY_DOT_CONNECT_SHA256;
  return digest && /^[a-f0-9]{64}$/.test(digest) ? digest : undefined;
}

export async function digest(value: string) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

function callback(value: unknown) {
  if (typeof value !== "string" || value.length > 512) return;
  let url: URL;
  try { url = new URL(value); } catch { return; }
  if (url.origin === "https://connectors.api.openai.com" && !url.username && !url.password && !url.search &&
      !url.hash && /^\/webhook\/mcp-events\/[\w-]{16,128}$/.test(url.pathname)) return url.href;
}

function webhookKey(value: unknown) {
  if (typeof value !== "string" || !/^whsec_[A-Za-z0-9+/]{32,86}={0,2}$/.test(value)) return;
  try {
    const bytes = Uint8Array.from(atob(value.slice(6)), character => character.charCodeAt(0));
    if (bytes.length >= 24 && bytes.length <= 64) return bytes;
  } catch { /* Invalid base64. */ }
}

export async function parseSubscription(params: Record<string, unknown>, owner: string, subscribe: boolean) {
  const delivery = object(params.delivery);
  const argumentsObject = object(params.arguments ?? {});
  if (params.name !== reviewEvent || !argumentsObject || Object.keys(argumentsObject).length ||
      delivery?.mode !== "webhook" || params.cursor != null) return;
  const url = callback(delivery.url);
  const ttl = params.ttlMs ?? 7 * day;
  if (!url || (subscribe && (typeof ttl !== "number" || !Number.isSafeInteger(ttl) || ttl < 60_000 || !webhookKey(delivery.secret)))) return;
  const id = `sub_${await digest(`${owner}\n${reviewEvent}\n${url}`)}`;
  return { id, owner, url, secret: subscribe ? delivery.secret as string : "", ttl: subscribe ? Math.min(ttl as number, 7 * day) : 0 };
}

async function signedPost(subscription: Pick<Subscription, "id" | "url" | "secret">, eventId: string, payload: object,
    previousSecret?: string) {
  const url = callback(subscription.url);
  if (!url) throw new Error("Invalid callback");
  const body = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signed = encoder.encode(`${eventId}.${timestamp}.${body}`);
  const keys = previousSecret ? [subscription.secret, previousSecret] : [subscription.secret];
  const signatures = await Promise.all(keys.map(async value => {
    const bytes = webhookKey(value);
    if (!bytes) throw new Error("Invalid signing key");
    const key = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, signed));
    return `v1,${btoa(String.fromCharCode(...signature))}`;
  }));
  return fetch(url, {
    method: "POST", body, redirect: "manual", signal: AbortSignal.timeout(8000),
    headers: {
      "content-type": "application/json", "webhook-id": eventId, "webhook-timestamp": timestamp,
      "webhook-signature": signatures.join(" "), "x-mcp-subscription-id": subscription.id,
    },
  });
}

export async function readBridge(env: BridgeEnvironment, request: object): Promise<unknown> {
  const origin = new URL(env.ANALYTICS_ORIGIN);
  if (origin.protocol !== "https:" || !env.CRON_SECRET) throw new Error("Analytics bridge is unavailable");
  // A cold dashboard read can take over 30s. Keep polling and billing queries on the short deadline.
  const timeout = object(request)?.kind === "report" ? 85_000 : 25_000;
  const response = await fetch(new URL("/api/cron/versy-analytics-dot", origin), {
    method: "POST", body: JSON.stringify(request), redirect: "manual", signal: AbortSignal.timeout(timeout),
    headers: { authorization: `Bearer ${env.CRON_SECRET}`, "content-type": "application/json" },
  });
  if (!response.ok) throw new Error(`The analytics bridge returned HTTP ${response.status}.`);
  const body = await response.text();
  if (body.length > 750_000) throw new Error("The result is too large. Request a narrower report or period.");
  return JSON.parse(body);
}

export function reviewState(env: BridgeEnvironment) {
  return env.VERSY_DOT_STATE?.getByName("versy-analytics");
}

export class VersyDotReviews {
  private delivering?: Promise<Response>;

  constructor(private readonly state: DurableObjectState, private readonly env: BridgeEnvironment) {}

  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === "/due") {
      this.delivering ??= this.deliverDue().finally(() => { this.delivering = undefined; });
      const result = await this.delivering;
      return result.clone();
    }
    const input = await request.json() as NonNullable<Awaited<ReturnType<typeof parseSubscription>>>;
    if (input.owner !== configuredOwner(this.env)) return new Response(null, { status: 403 });
    if (path === "/watch") {
      const now = Date.now();
      const config = watchConfig(this.env.VERSY_REVIEW_BRIEF);
      if (!config) return Response.json({ checks: [] });
      const storage = this.state.storage;
      const subscription = await storage.get<Subscription>("subscription");
      const active = subscription?.owner === configuredOwner(this.env) && (subscription?.expires ?? 0) > now;
      const state = await storage.get<WatchState>("watch") ?? { signals: [] };
      const requested = object(input)?.checkId;
      const checks = watchChecks(config, state, now, typeof requested === "string" ? requested : undefined);
      if (requested && checks.some(check => check.id === requested))
        await storage.put("watchLastRead", { id: requested, at: new Date(now).toISOString() });
      return Response.json({ checks, monitor: { active, expiresAt: active ? new Date(subscription!.expires).toISOString() : null,
        lastDelivered: await storage.get("watchDelivered"), lastCheckRead: await storage.get("watchLastRead"),
        sampleAt: state.summary?.observedAt, failureSince: state.failureSince } });
    }
    if (path === "/subscribe") return this.subscribe(input);
    if (path === "/unsubscribe") {
      const current = await this.state.storage.get<Subscription>("subscription");
      if (current?.id === input.id) await this.state.storage.delete("subscription");
      return Response.json({});
    }
    return new Response(null, { status: 404 });
  }

  private async subscribe(input: NonNullable<Awaited<ReturnType<typeof parseSubscription>>>) {
    const now = Date.now();
    const previous = await this.state.storage.get<Subscription>("subscription");
    if (previous?.owner === input.owner && previous.expires > now && previous.id !== input.id) {
      return Response.json({ error: "Stop the previous Versy Analytics subscription first." }, { status: 409 });
    }
    const unchanged = previous?.id === input.id && previous.secret === input.secret;
    if (!unchanged || now - previous.verified > 600_000) {
      const challenge = crypto.randomUUID();
      try {
        const response = await signedPost(input, `verify_${crypto.randomUUID()}`, { type: "verification", challenge });
        if (!response.ok || object(await response.json())?.challenge !== challenge) {
          return Response.json({ reason: "challenge_failed" }, { status: 422 });
        }
      } catch {
        return Response.json({ reason: "unreachable" }, { status: 422 });
      }
    }
    const result = await this.state.storage.transaction(async storage => {
      const current = await storage.get<Subscription>("subscription");
      if (current?.owner === input.owner && current.expires > now && current.id !== input.id) return;
      const rotated = current?.id === input.id && current.secret !== input.secret;
      const expires = now + input.ttl;
      await storage.put("subscription", {
        id: input.id, owner: input.owner, url: input.url, secret: input.secret, expires, verified: now,
        previousSecret: rotated ? current.secret : current?.previousSecret,
        rotated: rotated ? now : current?.rotated,
      } satisfies Subscription);
      return { id: input.id, refreshBefore: new Date(expires).toISOString(), cursor: null, truncated: false };
    });
    return result ? Response.json(result) : Response.json({ error: "A subscription already exists." }, { status: 409 });
  }

  private async deliverDue() {
    const subscription = await this.state.storage.get<Subscription>("subscription");
    const now = Date.now();
    if (!subscription || subscription.owner !== configuredOwner(this.env) || subscription.expires <= now) {
      return Response.json({ delivered: 0 });
    }
    const plan = object(await readBridge(this.env, { kind: "plan" }));
    if (!Array.isArray(plan?.checks)) throw new Error("Review plan unavailable");
    const config = watchConfig(this.env.VERSY_REVIEW_BRIEF);
    if (config && config.start <= now) {
      const state = await sampleRevenue(this.state.storage, now, query => readBridge(this.env, query));
      plan.checks.push(...watchChecks(config, state, now));
    }
    let delivered = 0;
    let failed = false;
    for (const check of plan.checks as Check[]) {
      const due = Date.parse(check.checkAt);
      if (!/^[\w-]{1,120}$/.test(check.id) || !Number.isFinite(due) || due > now || due < now - 7 * day) continue;
      const eventId = `evt_${await digest(`${check.id}\n${check.checkAt}`)}`;
      if (await this.state.storage.get(eventId)) continue;
      const current = await this.state.storage.get<Subscription>("subscription");
      if (current?.id !== subscription.id || current.expires <= Date.now()) break;
      try {
        const previous = now - (current.rotated ?? 0) < 600_000 ? current.previousSecret : undefined;
        const response = await signedPost(current, eventId, {
          eventId, name: reviewEvent, timestamp: new Date(due).toISOString(), data: { check_id: check.id }, cursor: null,
        }, previous);
        if (response.status === 410) {
          await this.state.storage.transaction(async storage => {
            const saved = await storage.get<Subscription>("subscription");
            if (saved?.id === current.id && saved.verified === current.verified) await storage.delete("subscription");
          });
          break;
        }
        if (!response.ok) {
          failed = true;
          continue;
        }
        await this.state.storage.put(eventId, due);
        if (check.id.startsWith("watch-"))
          await this.state.storage.put("watchDelivered", { id: check.id, at: new Date().toISOString(), status: response.status });
        delivered += 1;
      } catch {
        failed = true;
      }
    }
    return Response.json({ delivered, retry: failed }, { status: failed ? 502 : 200 });
  }
}
