import https from "node:https";
import { clearTimeout, setTimeout } from "node:timers";
import { Pool } from "pg";

type CommunityAccess = { id: string; discord_user_id: string | null; active: boolean };
type CourseUser = { discordId: string | null; whopMembershipId?: string | null; subscriptionStatus: string | null };
let pool: Pool | undefined;
const bridgeAgent = new https.Agent({ keepAlive: true, maxSockets: 8, maxFreeSockets: 4, scheduling: "lifo" });
const BRIDGE_RESPONSE_LIMIT = 4096;
const BRIDGE_READ_TIMEOUT_MS = 5000;
const BRIDGE_SECOND_READ_DELAY_MS = 40;
let secondBridgeReadInFlight = false;

type BridgeRequest = { operation: "managed"; membershipId: string } | {
  operation: "course"; discordId: string | null; membershipId: string | null; storedActive: boolean;
};

function bridgeRequest(endpoint: URL, secret: string, input: BridgeRequest, signal: AbortSignal): Promise<boolean> {
  const body = JSON.stringify(input);
  return new Promise((resolve, reject) => {
    const request = https.request(endpoint, {
      method: "POST",
      agent: bridgeAgent,
      signal,
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${secret}`,
        "Content-Type": "application/json",
        "Content-Length": Buffer.byteLength(body),
        "User-Agent": "Tap-and-Swipe/Community-Bridge",
      },
    }, (response) => {
      response.once("error", reject);
      response.once("aborted", () => reject(new Error("Community access bridge response was interrupted")));
      const status = response.statusCode ?? 0;
      if (status < 200 || status >= 300) {
        response.resume();
        reject(new Error(`Community access bridge returned HTTP ${status}`));
        return;
      }

      const chunks: Buffer[] = [];
      let bytes = 0;
      response.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > BRIDGE_RESPONSE_LIMIT) {
          response.destroy(new Error("Community access bridge response exceeded its size limit"));
          return;
        }
        chunks.push(chunk);
      });
      response.once("end", () => {
        try {
          const value: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          if (!value || typeof value !== "object" || !("allowed" in value) || typeof value.allowed !== "boolean") {
            throw new Error("Invalid access decision");
          }
          resolve(value.allowed);
        } catch {
          reject(new Error("Community access bridge returned an invalid response"));
        }
      });
    });
    request.once("error", reject);
    request.end(body);
  });
}

async function bridgeAccess(request: BridgeRequest): Promise<boolean | undefined> {
  const endpoint = process.env.LEGACY_COMMUNITY_ACCESS_URL?.trim();
  const secret = process.env.LEGACY_COMMUNITY_ACCESS_SECRET?.trim();
  if (!endpoint && !secret && process.env.TAP_COMMUNITY_D1_REQUIRED !== "true") return undefined;
  if (!endpoint || !secret) {
    throw new Error("Community access bridge is not configured");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("Community access bridge is not configured");
  }

  const timeout = AbortSignal.timeout(BRIDGE_READ_TIMEOUT_MS);
  const first = bridgeRequest(url, secret, request, timeout);
  let delay: ReturnType<typeof setTimeout> | undefined;
  try {
    const elapsed = new Promise<undefined>((resolve) => {
      delay = setTimeout(() => resolve(undefined), BRIDGE_SECOND_READ_DELAY_MS);
    });
    const decision = await Promise.race([first, elapsed]);
    if (decision !== undefined) return decision;
    if (secondBridgeReadInFlight) return await first;

    // Let both reads finish so their connections can be reused. Hold the cap until both settle.
    secondBridgeReadInFlight = true;
    const second = bridgeRequest(url, secret, request, timeout);
    void Promise.allSettled([first, second]).then(() => {
      secondBridgeReadInFlight = false;
    });
    return await Promise.race([first, second.catch(() => first)]);
  } finally {
    clearTimeout(delay);
  }
}

function communityPool() {
  if (!process.env.COMMUNITY_DATABASE_URL) return null;
  return pool ??= new Pool({
    connectionString: process.env.COMMUNITY_DATABASE_URL,
    max: 2, connectionTimeoutMillis: 5000, statement_timeout: 5000,
  });
}

export function hasAppSprintCheckout(...records: Array<Record<string, unknown> | null | undefined>) {
  return records.some((record) => {
    const metadata = record?.metadata as Record<string, unknown> | undefined;
    return typeof metadata?.community_checkout_id === "string"
      && typeof metadata.community_checkout_hash === "string"
      && typeof metadata.community_checkout_signature === "string";
  });
}

export async function isAppSprintManagedMembership(id: string | undefined) {
  if (!id) return false;
  const bridged = await bridgeAccess({ operation: "managed", membershipId: id });
  if (bridged !== undefined) return bridged;
  const db = communityPool();
  if (!db) return false;
  const result = await db.query("SELECT 1 FROM community_memberships WHERE id = $1", [id]);
  return result.rowCount !== 0;
}

export function isNewAppSprintCommunityMembership(membership: Record<string, unknown> | null) {
  const launch = Date.parse(process.env.COMMUNITY_LAUNCH_AT || "");
  const created = Date.parse(String(membership?.created_at ?? ""));
  const plans = (process.env.COMMUNITY_DIRECT_PLAN_IDS || "").split(",").map((id) => id.trim());
  const nestedPlan = membership?.plan as { id?: string } | undefined;
  const plan = membership?.plan_id ?? nestedPlan?.id;
  return Number.isFinite(launch) && Number.isFinite(created) && created >= launch
    && typeof plan === "string" && plans.includes(plan);
}

export function resolveCommunityCourseAccess(user: CourseUser, memberships: CommunityAccess[]) {
  const owned = memberships.find((row) => row.id === user.whopMembershipId);
  // A migrated membership's paid term replaces its historical stored status.
  if (owned) return owned.discord_user_id === user.discordId && owned.active;
  return memberships.some((row) => row.discord_user_id === user.discordId && row.active)
    || user.subscriptionStatus === "active";
}

export async function hasCommunityCourseAccess(user: CourseUser) {
  const membershipId = user.whopMembershipId ?? null;
  const storedActive = user.subscriptionStatus === "active";
  // Without a saved membership ID, a ledger row cannot override legacy access.
  // Without either ID, the ledger query would also return no matching rows.
  if (membershipId === null && (storedActive || user.discordId === null)) return storedActive;

  const bridged = await bridgeAccess({ operation: "course", discordId: user.discordId,
    membershipId, storedActive });
  if (bridged !== undefined) return bridged;
  const db = communityPool();
  if (!db) return storedActive;
  const result = await db.query<CommunityAccess>(`SELECT id, discord_user_id, paid_until > now() AS active
    FROM community_memberships WHERE discord_user_id = $1 OR id = $2`,
    [user.discordId, membershipId]);
  return resolveCommunityCourseAccess(user, result.rows);
}
