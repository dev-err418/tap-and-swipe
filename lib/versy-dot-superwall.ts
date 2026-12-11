const appIds = { ios: 51393, android: 58115 } as const;

export const superwallViews = ["installs", "paywall_opens", "subscriptions"] as const;
const dimensions = {
  day: "toDate(ts)",
  country: "upper(ifNull(countryCode, ''))",
  placement: "ifNull(placement, '')",
  product: "ifNull(productId, '')",
} as const;

type Platform = keyof typeof appIds;
type Dimension = keyof typeof dimensions;
type View = typeof superwallViews[number];

export function queryDate(value: unknown): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const parsed = new Date(value);
  if (Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value) return value;
}

export function queryRange(from: unknown, to: unknown, maxDays = 90) {
  const start = queryDate(from);
  const end = queryDate(to);
  if (!start || !end || end <= start || Date.parse(end) - Date.parse(start) > maxDays * 86400000) return;
  return { start, end };
}

export function buildVersySuperwallQuery(input: Record<string, unknown>) {
  const range = queryRange(input.from, input.to);
  const { platform, view, group_by } = input;
  if (!range || (platform !== "ios" && platform !== "android") ||
      typeof view !== "string" || !(superwallViews as readonly string[]).includes(view) ||
      !Array.isArray(group_by) || group_by.length > 3 || new Set(group_by).size !== group_by.length ||
      !group_by.every((key): key is Dimension => typeof key === "string" && Object.hasOwn(dimensions, key))) return;
  const country = input.country;
  if (country !== undefined && (typeof country !== "string" || !/^[A-Z]{2}$/.test(country))) return;
  const source = view as View;
  if (source === "installs" && group_by.some(key => key === "placement" || key === "product")) return;
  const revenue = source === "subscriptions";
  const dimension = (key: Dimension) => revenue || key === "day" ? dimensions[key] :
    key === "country" ? "upper(breakdown['countryCode'])" :
    key === "product" ? "breakdown['productId']" : "breakdown['placement']";
  const selected = group_by.map(key => `${dimension(key)} AS ${key}`);
  const filters = country ? `AND ${dimension("country")} = '${country}'` : "";
  const from = `ts >= toDateTime('${range.start}', 'UTC') AND ts < toDateTime('${range.end}', 'UTC') AND ts < now()`;
  const group = group_by.length ? `GROUP BY ${group_by.join(", ")} ORDER BY ${group_by.join(", ")}` : "";
  const identity = `applicationId = ${appIds[platform]} AND isSandbox = 0`;
  const sql = revenue ? `
    SELECT ${[...selected,
      "countIf(name = 'initial_purchase' AND period = 'trial' AND refund = 0) AS trial_starts",
      "countIf(name = 'initial_purchase' AND period != 'trial' AND refund = 0 AND price > 0) AS upfront_purchases",
      "countIf(name = 'renewal' AND is_trial_conversion = 1 AND refund = 0) AS trial_conversions",
      "countIf(refund = 1) AS refunds",
      "countIf(refund = 0 AND price > 0) AS billed_transactions",
      "round(sumIf(proceeds, refund = 0) - sumIf(abs(proceeds), refund = 1), 2) AS net_proceeds_usd",
    ].join(", ")}
    FROM (
      SELECT refund, record.1 AS ts, record.2 AS name, lower(ifNull(record.3,'')) AS period, record.4 AS is_trial_conversion,
        ifNull(record.5, 0) AS price, toFloat64(ifNull(record.6, 0)) AS proceeds,
        record.7 AS countryCode, record.8 AS placement, record.9 AS productId
      FROM (
        SELECT originalTransactionId, coalesce(nullIf(transactionId, ''), id) AS txn, isRefund AS refund,
          argMax(tuple(ts, name, periodType, isTrialConversion, price, proceeds, countryCode, placement, productId),
            tuple(attributionTs, insertedAt)) AS record
        FROM open_revenue.attributed_events_by_ts_rep FINAL
        WHERE ${identity} AND ${from} AND isFamilyShare = 0
          AND integration = '${platform === "ios" ? "app_store_connect" : "google_play"}'
          AND (name IN ('initial_purchase', 'renewal', 'non_renewing_purchase') OR isRefund = 1)
        GROUP BY originalTransactionId, txn, refund
      )
    ) WHERE 1 ${filters} ${group} LIMIT 1000 FORMAT JSON`
    : `SELECT ${[...selected, "uniqIfMerge(vendorIds) AS users"].join(", ")}
       FROM open_revenue.sdk_events_agg
       WHERE ${identity} AND ${from} ${filters}
         AND name = '${source === "installs" ? "first_seen" : "paywall_open"}'
         AND tsType = '${source === "installs" ? "install_time" : "event_time"}'
       ${group} LIMIT 1000 FORMAT JSON`;
  return { sql, platform: platform as Platform, view: source };
}
