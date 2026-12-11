import { queryRange } from "./versy-dot-superwall";

export function buildVersyNoteQuery(from: unknown, to: unknown) {
  const range = queryRange(from, to);
  if (!range) return;
  const { start, end } = range;

  return `
WITH now64(3) AS read_at, toUnixTimestamp64Milli(read_at) AS cutoff,
  cohort AS (
    SELECT appUserId AS uid, JSONExtractString(value,'flow') AS flow,
      JSONExtractString(value,'allocation') AS allocation, JSONExtractString(value,'variant') AS arm,
      toInt64(JSONExtractFloat(value,'assignedAt')) AS assigned,
      toInt64(JSONExtractFloat(value,'paywallViewedAt')) AS paywall,
      toDate(fromUnixTimestamp64Milli(assigned), 'Europe/Paris') AS entry_day
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId=51393 AND isSandbox=0 AND isDeleted=0 AND ts < read_at
      AND key='vn1_versy_paywall_note_v1' AND JSONExtractString(value,'environment')='production'
      AND JSONExtractBool(value,'randomized') AND JSONExtractInt(value,'schema')=1
      AND JSONExtractString(value,'experiment')='versy_paywall_note_v1'
      AND assigned BETWEEN 1 AND cutoff AND arm IN ('note','control') AND allocation IN ('50_50','1_2','20_80')
      AND notEmpty(JSONExtractString(value,'yearlyProduct'))
      AND entry_day >= toDate('${start}') AND entry_day < toDate('${end}')
  ),
  installs AS (
    SELECT appUserId AS uid, argMin(upper(JSONExtractString(headers,'Cf-Ipcountry')),ts) AS ip_country
    FROM sw.demand_score_events_rep
    WHERE applicationId=51393 AND isSandbox=0 AND isDeleted=0 AND name='device_attributes'
      AND ts < read_at AND appUserId IN (SELECT uid FROM cohort)
    GROUP BY uid
  ),
  ledger AS (
    SELECT originalTransactionId AS orig, coalesce(nullIf(transactionId,''),id) AS txn, isRefund AS refund,
      argMax(tuple(ifNull(appUserId,''),name,lower(ifNull(periodType,'')),
        toUnixTimestamp64Milli(if(isRefund=1,ts,purchasedAt)),toFloat64(proceeds),toFloat64(price)),
        tuple(attributionTs,insertedAt)) AS record
    FROM open_revenue.attributed_events_by_ts_rep FINAL
    WHERE applicationId=51393 AND isSandbox=0 AND integration='app_store_connect' AND isFamilyShare=0
      AND ts >= toDateTime('2026-10-25', 'UTC') AND ts < read_at
      AND (name IN ('initial_purchase','renewal','non_renewing_purchase') OR isRefund=1)
    GROUP BY orig,txn,refund
  ),
  chains AS (
    SELECT orig,min(record.4) AS first_at,argMinIf(record.1,record.4,notEmpty(record.1)) AS owner
    FROM ledger WHERE record.2 IN ('initial_purchase','non_renewing_purchase') AND refund=0 AND notEmpty(orig)
    GROUP BY orig
  ),
  events AS (
    SELECT if(empty(c.owner),l.record.1,c.owner) AS outcome_uid,
      if(c.first_at=0,l.record.4,c.first_at) AS first_at,l.refund AS refund,
      l.record.2 AS kind,l.record.3 AS period,l.record.4 AS occurred,l.record.5 AS proceeds,l.record.6 AS price
    FROM ledger l LEFT JOIN chains c ON l.orig=c.orig WHERE notEmpty(outcome_uid)
  ),
  people AS (
    SELECT c.uid AS uid,c.flow AS flow,c.allocation AS allocation,c.arm AS arm,c.assigned AS assigned,
      multiIf(i.ip_country='ES','ES',i.ip_country='FR','FR',
        match(i.ip_country,'^[A-Z]{2}$') AND i.ip_country NOT IN ('XX','ZZ'),'other','unknown') AS market,
      c.paywall BETWEEN c.assigned AND c.assigned+172800000 AS paywall48,
      max(e.kind='initial_purchase' AND e.refund=0 AND (e.period='trial' OR ifNull(e.price,0)>0)
        AND e.first_at>=c.assigned AND e.occurred BETWEEN c.assigned AND c.assigned+172800000) AS start48,
      max(e.refund=0 AND e.period!='trial' AND ifNull(e.price,0)>0 AND e.first_at>=c.assigned
        AND e.occurred BETWEEN c.assigned AND c.assigned+691200000) AS paid8,
      max(e.refund=1 AND e.first_at>=c.assigned AND e.occurred BETWEEN c.assigned AND c.assigned+691200000) AS refunded8,
      sumIf(if(e.refund=1,-abs(ifNull(e.proceeds,0)),ifNull(e.proceeds,0)),
        e.first_at>=c.assigned AND e.occurred BETWEEN c.assigned AND c.assigned+691200000) AS net8,
      countIf(isNull(e.proceeds) AND (e.refund=1 OR (e.kind!='' AND e.period!='trial'))
        AND e.first_at>=c.assigned AND e.occurred BETWEEN c.assigned AND c.assigned+691200000) AS missing8
    FROM cohort c LEFT JOIN installs i ON c.uid=i.uid LEFT JOIN events e ON c.uid=e.outcome_uid
    GROUP BY uid,flow,allocation,arm,assigned,market,paywall48
  )
SELECT toString(read_at) AS cutoff_utc,market,flow,allocation,arm,count() AS enrolled,
  countIf(assigned<=cutoff-172800000) AS eligible_48h,
  sumIf(paywall48,assigned<=cutoff-172800000) AS reached_paywall_48h,
  sumIf(start48,assigned<=cutoff-172800000) AS subscription_starts_48h,
  countIf(assigned<=cutoff-691200000) AS eligible_d8,
  sumIf(paid8,assigned<=cutoff-691200000) AS paid_d8,
  sumIf(refunded8,assigned<=cutoff-691200000) AS refunded_d8,
  round(sumIf(net8,assigned<=cutoff-691200000),2) AS net_d8_usd,
  round(sumIf(net8*net8,assigned<=cutoff-691200000),4) AS sum_squared_net_d8_usd,
  sumIf(missing8,assigned<=cutoff-691200000) AS transactions_missing_proceeds_d8
FROM people GROUP BY market,flow,allocation,arm ORDER BY market,flow,allocation,arm FORMAT JSON
`;
}
