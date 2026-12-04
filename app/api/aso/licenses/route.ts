import { NextResponse } from "next/server";
import { legacyAsoPool } from "@/lib/aso-db";
import { callTapAso, tapAsoUsesD1 } from "@/lib/aso-d1-bridge";
import { isAsoAdmin } from "@/lib/aso-admin-auth";
import crypto from "crypto";

// GET /api/aso/licenses — List all license keys
export async function GET(req: Request) {
  if (!(await isAsoAdmin())) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const url = new URL(req.url);
  const limit = parseInt(url.searchParams.get("limit") ?? "0", 10);
  const search = url.searchParams.get("search")?.trim() || "";

  if (tapAsoUsesD1()) return NextResponse.json(await callTapAso("licenses-list", { search, limit: limit > 0 ? limit : 0 }));

  let query = "SELECT * FROM aso_licenses";
  const params: (string | number)[] = [];

  if (search) {
    params.push(`%${search}%`);
    query += ` WHERE key ILIKE $1 OR email ILIKE $1 OR stripe_customer_id ILIKE $1 OR whop_membership_id ILIKE $1`;
  }

  query += " ORDER BY created_at DESC";

  if (limit > 0) {
    params.push(limit);
    query += ` LIMIT $${params.length}`;
  }

  const { rows } = await legacyAsoPool().query(query, params.length > 0 ? params : undefined);

  return NextResponse.json(rows);
}

// POST /api/aso/licenses — Generate a new license key
export async function POST(req: Request) {
  if (!(await isAsoAdmin())) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const email = body.email || null;
  if (tapAsoUsesD1()) return NextResponse.json(await callTapAso("license-create", { email }));

  const segments = Array.from({ length: 4 }, () =>
    crypto.randomBytes(2).toString("hex").toUpperCase()
  );
  const key = `ASO-${segments.join("-")}`;

  await legacyAsoPool().query(
    "INSERT INTO aso_licenses (key, email) VALUES ($1, $2)",
    [key, email]
  );

  return NextResponse.json({ key, email });
}

const EDITABLE_COLUMNS = new Set(["email", "stripe_customer_id", "active", "machine_id", "plan"]);

// PATCH /api/aso/licenses — Update license fields
export async function PATCH(req: Request) {
  if (!(await isAsoAdmin())) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const { key, reset_machine, ...updates } = body;

  if (!key) {
    return NextResponse.json({ error: "key is required" }, { status: 400 });
  }

  if (reset_machine) {
    if (tapAsoUsesD1()) await callTapAso("license-reset-machine", { key });
    else await legacyAsoPool().query("UPDATE aso_licenses SET machine_id = NULL WHERE key = $1", [key]);
    return NextResponse.json({ key, machine_id: null });
  }

  const valid = Object.entries(updates).filter(([field]) => EDITABLE_COLUMNS.has(field));
  if (valid.length === 0) {
    return NextResponse.json({ error: "No valid fields to update" }, { status: 400 });
  }
  if (tapAsoUsesD1()) {
    await callTapAso("license-update", { key, updates: Object.fromEntries(valid.map(([field, value]) => [field, value === "" ? null : value])) });
    return NextResponse.json({ key, updated: valid.map(([field]) => field) });
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const shouldClearAbuseState = updates.active === true;

  for (const [col, val] of valid) {
    params.push(val === "" ? null : val);
    sets.push(`${col} = $${params.length}`);
  }

  if (shouldClearAbuseState) {
    sets.push("status = 'active'", "warned_at = NULL", "appeal_token = NULL");
  }

  params.push(key);
  await legacyAsoPool().query(
    `UPDATE aso_licenses SET ${sets.join(", ")} WHERE key = $${params.length}`,
    params
  );

  return NextResponse.json({ key, updated: Object.keys(updates).filter((k) => EDITABLE_COLUMNS.has(k)) });
}

// DELETE /api/aso/licenses — Remove a license
export async function DELETE(req: Request) {
  if (!(await isAsoAdmin())) {
    return NextResponse.json({ error: "Not available" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const { key } = body;

  if (!key) {
    return NextResponse.json({ error: "key is required" }, { status: 400 });
  }

  if (tapAsoUsesD1()) await callTapAso("license-delete", { key });
  else await legacyAsoPool().query("DELETE FROM aso_licenses WHERE key = $1", [key]);

  return NextResponse.json({ deleted: key });
}
