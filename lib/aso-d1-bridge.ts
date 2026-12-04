import { z } from "zod";

const provisionResult = z.object({ key: z.string(), isNew: z.boolean() });
const rowsResult = z.array(z.record(z.string(), z.any()));
const envelope = z.object({ result: z.unknown() });
const operations = {
  "stripe-provision": provisionResult,
  "whop-provision": provisionResult,
  "stripe-active": z.null(),
  "whop-active": z.null(),
  "mail-claim": z.enum(["claimed", "already_sent", "in_progress", "missing_license"]),
  "mail-finish": z.boolean(),
  "licenses-list": rowsResult,
  "license-create": z.object({ key: z.string(), email: z.string().nullable() }),
  "license-update": z.null(),
  "license-reset-machine": z.null(),
  "license-delete": z.null(),
  "abuse-clear": z.boolean(),
  "abuse-revoke": z.object({ revoked: z.boolean(), customer: z.string().nullable() }),
  "feedback-list": rowsResult,
  "feedback-delete": z.null(),
  "analytics": z.object({ rows: rowsResult, usageRows: rowsResult, trialAbuse: rowsResult }),
  "debug-recent": rowsResult,
  "debug-update-plan": z.null(),
  "debug-delete-test": z.number().int().nonnegative(),
} as const;

type OperationInputs = {
  "stripe-provision": { email: string; customer: string; plan: string };
  "whop-provision": { email: string; membership: string; plan: string; manageUrl?: string };
  "stripe-active": { customer: string; active: boolean };
  "whop-active": { membership: string; active: boolean };
  "mail-claim": { key: string; owner: string; isNew: boolean };
  "mail-finish": { key: string; owner: string; sent: boolean };
  "licenses-list": { search: string; limit: number };
  "license-create": { email: string | null };
  "license-update": { key: string; updates: Record<string, unknown> };
  "license-reset-machine": { key: string };
  "license-delete": { key: string };
  "abuse-clear": { key: string };
  "abuse-revoke": { key: string };
  "feedback-list": Record<string, never>;
  "feedback-delete": { id: string | number };
  "analytics": { minutes: number };
  "debug-recent": Record<string, never>;
  "debug-update-plan": { customer: string; plan: string };
  "debug-delete-test": Record<string, never>;
};

export function tapAsoUsesD1() {
  return process.env.TAP_ASO_D1_ENABLED === "true";
}

export async function callTapAso<Operation extends keyof typeof operations>(
  operation: Operation,
  input: OperationInputs[Operation],
): Promise<z.output<(typeof operations)[Operation]>> {
  const origin = process.env.TAP_ASO_D1_ORIGIN;
  const secret = process.env.TAP_ASO_D1_SECRET;
  if (!tapAsoUsesD1() || !origin || !secret) throw new Error("ASO D1 bridge is not configured");
  const target = new URL(origin);
  if (target.protocol !== "https:" || target.username || target.password || target.pathname !== "/" || target.search || target.hash) {
    throw new Error("ASO D1 bridge origin is invalid");
  }
  const response = await fetch(new URL("/internal/tap/aso/v1", target), {
    method: "POST",
    headers: { "content-type": "application/json", "x-tap-aso-secret": secret },
    body: JSON.stringify({ ...input, operation }),
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`ASO D1 bridge ${operation} failed with status ${response.status}`);
  const body = envelope.safeParse(await response.json().catch(() => null));
  const decoded = operations[operation].safeParse(body.success ? body.data.result : undefined);
  if (!decoded.success) throw new Error(`ASO D1 bridge ${operation} returned an invalid response`);
  return decoded.data as z.output<(typeof operations)[Operation]>;
}
