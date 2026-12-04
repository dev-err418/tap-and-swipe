type Query = (sql: string, values: unknown[]) => Promise<{ rows: unknown[] }>;
type Claim = "claimed" | "already_sent" | "in_progress" | "missing_license";

// Keep delivery separate from key creation so a webhook retry can recover a
// failed send. The database claim serializes activation and payment webhooks.
export async function deliverLicenseEmailWithClaim(
  claim: () => Promise<Claim>,
  finish: (sent: boolean) => Promise<void>,
  send: () => Promise<boolean>,
): Promise<boolean> {
  const state = await claim();
  if (state === "missing_license") throw new Error("License missing during email delivery");
  if (state === "in_progress") throw new Error("License email delivery is in progress; retry webhook");
  if (state !== "claimed") return false;

  let sent: boolean;
  try {
    sent = await send();
  } catch {
    sent = false;
  }
  await finish(sent);
  if (!sent) throw new Error("License email failed; retry webhook");
  return true;
}

export async function deliverLicenseEmailOnce(
  key: string,
  isNew: boolean,
  query: Query,
  send: () => Promise<boolean>,
): Promise<boolean> {
  return deliverLicenseEmailWithClaim(async () => {
    const claim = await query(`UPDATE aso_licenses
      SET license_email_claimed_until = now() + interval '2 minutes',
          license_email_last_attempt_at = now(), license_email_last_error = NULL
      WHERE key = $1 AND active = true AND license_email_sent_at IS NULL
        AND (license_email_claimed_until IS NULL OR license_email_claimed_until < now())
        AND ($2::boolean OR created_at >= now() - interval '6 hours'
             OR license_email_last_attempt_at IS NOT NULL)
      RETURNING key`, [key, isNew]);
    if (claim.rows.length) return "claimed";
    const current = await query(`SELECT license_email_sent_at, license_email_claimed_until
      FROM aso_licenses WHERE key = $1`, [key]);
    const row = current.rows[0] as { license_email_sent_at: unknown; license_email_claimed_until: unknown } | undefined;
    if (!row) return "missing_license";
    if (!row.license_email_sent_at && row.license_email_claimed_until) return "in_progress";
    return "already_sent";
  }, async (sent) => {
    if (sent) {
      await query(`UPDATE aso_licenses SET license_email_sent_at = now(),
        license_email_claimed_until = NULL, license_email_last_error = NULL WHERE key = $1`, [key]);
      return;
    }
    await query(`UPDATE aso_licenses SET license_email_claimed_until = NULL,
      license_email_last_error = 'plunk_send_failed' WHERE key = $1
      AND license_email_sent_at IS NULL`, [key]);
  }, send);
}
