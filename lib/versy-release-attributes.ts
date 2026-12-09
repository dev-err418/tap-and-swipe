import "server-only";
import { querySuperwall } from "./mobile-app-analytics";
import type { PaywallAttribute } from "./native-paywall-analytics";

export const VERSY_IOS_APPLICATION = 51393;
export const VERSY_ORGANIZATION = 25476;
const PAGE_SIZE = 1_000;
const LIMIT = 40_000;

export function quoteVersyAttribute(value: string) {
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`;
}

export async function loadVersyReleaseAttributes(keys: string[], apiKey: string): Promise<PaywallAttribute[]> {
  const attributes: PaywallAttribute[] = [];
  let cursor: PaywallAttribute | undefined;
  for (;;) {
    const rows: PaywallAttribute[] = await querySuperwall<PaywallAttribute>(`
      SELECT appUserId, key, value FROM sw.user_attributes_rep FINAL
      WHERE applicationId = ${VERSY_IOS_APPLICATION} AND isSandbox = 0 AND isDeleted = 0 AND ts < now()
        AND key IN (${keys.map(quoteVersyAttribute).join(", ")})
        ${cursor ? `AND (appUserId, key) > (${quoteVersyAttribute(cursor.appUserId)}, ${quoteVersyAttribute(cursor.key)})` : ""}
      ORDER BY appUserId, key LIMIT ${PAGE_SIZE} FORMAT JSON
    `, VERSY_ORGANIZATION, apiKey);
    attributes.push(...rows);
    if (attributes.length > LIMIT) throw new Error("Versy experiment attributes exceed the reporting limit");
    if (rows.length < PAGE_SIZE) return attributes;
    const next = rows.at(-1)!;
    if (cursor && cursor.appUserId === next.appUserId && cursor.key === next.key) throw new Error("Versy experiment pagination stalled");
    cursor = next;
  }
}
