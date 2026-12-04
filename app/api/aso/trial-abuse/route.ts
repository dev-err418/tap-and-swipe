import { NextResponse } from "next/server";
import { legacyAsoPool } from "@/lib/aso-db";
import { callTapAso, tapAsoUsesD1 } from "@/lib/aso-d1-bridge";
import { isAsoAdmin } from "@/lib/aso-admin-auth";
import { stripe } from "@/lib/stripe";

async function cancelStripeSubscription(key: string, knownCustomer?: string | null) {
  try {
    const customerId = knownCustomer === undefined ? (await legacyAsoPool().query(
      "SELECT stripe_customer_id FROM aso_licenses WHERE key = $1", [key]
    )).rows[0]?.stripe_customer_id : knownCustomer;
    if (!customerId) return;
    const subs = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 10 });
    for (const sub of subs.data.filter((s) => s.status === "active" || s.status === "trialing")) {
      await stripe.subscriptions.cancel(sub.id);
    }
  } catch (e) {
    console.error(`[TrialAbuse] Failed to cancel Stripe subscription for ${key}:`, e);
  }
}

export async function POST(req: Request) {
  if (!(await isAsoAdmin())) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const { key, action } = await req.json();
  if (!key || typeof key !== "string") {
    return NextResponse.json({ error: "missing_key" }, { status: 400 });
  }

  if (action === "clear") {
    if (tapAsoUsesD1()) return NextResponse.json({ cleared: await callTapAso("abuse-clear", { key }) });
    const { rowCount } = await legacyAsoPool().query(
      "UPDATE aso_licenses SET status = 'active', active = true, warned_at = NULL, appeal_token = NULL WHERE key = $1",
      [key]
    );
    return NextResponse.json({ cleared: (rowCount ?? 0) > 0 });
  }

  if (action === "revoke") {
    if (tapAsoUsesD1()) {
      const { revoked, customer } = await callTapAso("abuse-revoke", { key });
      if (revoked) await cancelStripeSubscription(key, customer);
      return NextResponse.json({ revoked });
    }
    const { rowCount } = await legacyAsoPool().query(
      "UPDATE aso_licenses SET status = 'revoked', active = false WHERE key = $1",
      [key]
    );
    if ((rowCount ?? 0) > 0) await cancelStripeSubscription(key);
    return NextResponse.json({ revoked: (rowCount ?? 0) > 0 });
  }

  return NextResponse.json({ error: "invalid_action" }, { status: 400 });
}
