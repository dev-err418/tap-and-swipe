const people = (organicOnly = false, liveSince?: string) => `WITH
  toDateTime64('__SINCE__ 00:00:00', 6, 'Europe/Paris') AS floor_ts,
  now64(3) AS cutoff_ts,
  toUnixTimestamp64Milli(cutoff_ts) AS cutoff_ms,
  toStartOfHour(now() - INTERVAL 167 HOUR) AS raw_floor,
  recent_installs AS (
    SELECT applicationId, JSONExtractString(meta,'vendorId') AS device, min(ts) AS installed,
      argMin(appUserId,ts) AS uid,
      argMin(JSONExtractString(headers,'Cf-Ipcountry'),ts) AS install_country
    FROM sw.events_rep
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0 AND name='first_seen'
      AND ts > toStartOfHour(now() - INTERVAL 167 HOUR) AND ts >= floor_ts AND ts < cutoff_ts AND ts < now()
      AND notEmpty(device) AND notEmpty(appUserId)
    GROUP BY applicationId,device
  ),
  older_devices AS (
    SELECT toUInt32(applicationId) AS applicationId,appUserId AS uid,
      anyIf(value,key='$vendorId') AS device,
      parseDateTime64BestEffortOrNull(anyIf(value,key='$appInstallDate'),6,'UTC') AS installed,
      anyIf(value,key='$ipCountry') AS install_country
    FROM sw.device_attributes_rep FINAL
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0
      AND ts >= floor_ts AND ts < cutoff_ts AND ts < now()
      AND key IN ('$vendorId','$appInstallDate','$ipCountry')
    GROUP BY applicationId,uid
    HAVING installed >= floor_ts AND installed <= raw_floor AND notEmpty(device) AND notEmpty(uid)
  ),
  -- A reinstall can leave several historical users on one device. Resolve
  -- equal priorities consistently across both independently executed queries.
  installs AS (
    SELECT applicationId,device,argMin(installed,tuple(priority,d.installed,d.uid,d.install_country)) AS installed,
      argMin(uid,tuple(priority,d.installed,d.uid,d.install_country)) AS uid,argMin(install_country,tuple(priority,d.installed,d.uid,d.install_country)) AS install_country
    FROM (
      SELECT applicationId,device,installed,uid,install_country,0 AS priority FROM recent_installs
      UNION ALL
      SELECT applicationId,device,assumeNotNull(installed),uid,install_country,1 AS priority FROM older_devices
    ) d
    GROUP BY applicationId,device
  ),
  attrs AS (
    SELECT applicationId, appUserId,
      anyIf(value, key='acquisition_source') AS src,
      anyIf(value, key='acquisition_campaign_id') AS raw_cid,
      anyIf(value, key='apple_search_ads_attribution') AS apple,
      coalesce(nullIf(anyIf(value, key='country'), ''), anyIf(value, key='ipCountry')) AS reported_country
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0 AND ts >= floor_ts - INTERVAL 1 DAY AND ts < cutoff_ts
      AND key IN ('acquisition_source','acquisition_campaign_id','apple_search_ads_attribution','country','ipCountry')
    GROUP BY applicationId, appUserId
  ),
  people AS (
    SELECT i.applicationId AS app, i.device AS device, toDate(i.installed, 'Europe/Paris') AS day,
      toUnixTimestamp64Milli(i.installed) AS installed_ms,
      upper(if(match(reported_country,'^[A-Za-z]{2}$'), reported_country,
        if(match(i.install_country,'^[A-Za-z]{2}$'), i.install_country, 'ZZ'))) AS country,
      multiIf(lower(trim(src))='meta', if(match(raw_cid,'^[0-9]+$'),raw_cid,'unknown'),
              lower(trim(apple))='true','apple','organic') AS channel
    FROM ${liveSince ? `(SELECT * FROM installs WHERE installed >= toDateTime64('${liveSince} 00:00:00',6,'Europe/Paris'))` : "installs"} i
    LEFT JOIN attrs a ON toUInt64(i.applicationId)=a.applicationId AND i.uid=a.appUserId
    ${organicOnly ? "WHERE lower(trim(src)) IN ('','organic') AND lower(trim(apple))!='true' AND empty(raw_cid)" : ""}
  ),
  ledger AS (
    SELECT applicationId, assumeNotNull(vendorId) AS device, originalTransactionId,
      coalesce(nullIf(transactionId,''), id) AS txn, isRefund AS refund,
      argMax(isTrialConversion, tuple(attributionTs,insertedAt)) AS converted,
      argMax(name, tuple(attributionTs,insertedAt)) AS kind,
      argMax(ifNull(lower(periodType),''), tuple(attributionTs,insertedAt)) AS period,
      argMax(toUnixTimestamp64Milli(if(isRefund=1 OR name='cancellation',ts,purchasedAt)), tuple(attributionTs,insertedAt)) AS occurred,
      argMax(tuple(proceeds,price), tuple(attributionTs,insertedAt)) AS amounts
    FROM open_revenue.attributed_events_by_ts_rep FINAL
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isFamilyShare=0
      AND integration IN ('app_store_connect','google_play')
      AND ts >= floor_ts AND ts < cutoff_ts AND ts < now()
      AND notEmpty(ifNull(vendorId,''))
      AND (name IN ('initial_purchase','renewal','non_renewing_purchase') OR isRefund=1)
    GROUP BY applicationId,device,originalTransactionId,txn,refund
  ),
  -- Day 0 starts at install. Include the seventh billing day, stopping before
  -- 192 hours. Preserve installs with no matching transaction.
  windowed AS (
    SELECT p.app AS app,p.device AS device,p.day AS day,p.installed_ms AS installed_ms,p.country AS country,p.channel AS channel,
      l.originalTransactionId AS chain,l.txn AS txn,l.kind AS kind,l.period AS period,l.refund AS refund,
      l.converted AS converted,l.occurred AS occurred,l.amounts.1 AS proceeds,l.amounts.2 AS price,
      (l.occurred >= p.installed_ms-60000 AND l.occurred < p.installed_ms+691200000
       AND l.occurred < cutoff_ms) AS in_window
    FROM people p LEFT JOIN ledger l ON p.app=l.applicationId AND p.device=l.device
  )`;

// Sessions only need the existence of a paid transaction in the install window.
// Keep transaction deduplication but skip subscription arrays, trial and net calculations.
const payers = `,
  per_install AS (
    SELECT app,device,day,country,channel,installed_ms,
      max(in_window AND refund=0 AND ifNull(price,0)>0) AS paying
    FROM windowed GROUP BY app,device,day,country,channel,installed_ms
  )`;

const revenue = `,
  subscriptions AS (
    SELECT app,device,day,country,channel,chain,any(installed_ms) AS install_ms,
      minIf(occurred,in_window AND kind='initial_purchase' AND period='trial' AND refund=0) AS trial_ms,
      minIf(occurred,in_window AND converted=1 AND refund=0 AND ifNull(price,0)>0) AS first_bill_ms,
      argMinIf(tuple(txn,ifNull(proceeds,0)),tuple(occurred,txn),
        in_window AND converted=1 AND refund=0 AND ifNull(price,0)>0) AS first_bill,
      groupArrayIf(tuple(txn,abs(ifNull(proceeds,0))),in_window AND refund=1) AS refunds,
      max(in_window AND kind='initial_purchase' AND period!='trial' AND refund=0 AND ifNull(price,0)>0) AS upfront,
      max(in_window AND refund=0 AND ifNull(price,0)>0) AS payer,
      sumIf(if(refund=1,-abs(ifNull(proceeds,0)),ifNull(proceeds,0)),in_window) AS booked,
      countIf(in_window AND (refund=1 OR period!='trial' OR ifNull(price,0)>0) AND isNull(proceeds)) AS missing
    FROM windowed GROUP BY app,device,day,country,channel,chain
  ),
  per_install AS (
    SELECT app,device,day,country,channel,any(install_ms) AS installed_ms,
      max(trial_ms>0) AS trial, max(trial_ms>0 OR upfront) AS started, max(payer) AS paying,
      max(notEmpty(chain) AND trial_ms>0 AND first_bill_ms>=trial_ms) AS converted_trial,
      sumIf(first_bill.2 - arraySum(r -> if(r.1=first_bill.1,r.2,0), refunds),
        notEmpty(chain) AND trial_ms>0 AND first_bill_ms>=trial_ms) AS trial_net_usd,
      sum(booked) AS net_usd, sum(missing) AS missing_usd
    FROM subscriptions GROUP BY app,device,day,country,channel
  )`;

const cohorts = `SELECT if(app=51393,'ios','android') AS platform,toString(day) AS date,country,channel,
  toUInt32(count()) AS installs, toUInt32(countIf(trial)) AS trials,
  toUInt32(countIf(started)) AS starts, toUInt32(countIf(paying)) AS paid,
  toUInt32(countIf(converted_trial)) AS converted,
  toFloat64(sum(trial_net_usd)) AS convertedNet,
  toUInt32(sum(missing_usd)) AS missingMoney, toFloat64(sum(net_usd)) AS net
FROM per_install
GROUP BY app,day,country,channel
ORDER BY day,country,channel LIMIT 50000 FORMAT JSON`;

const activity = `-- Read both settled weeks and their complete return windows. Hourly buckets
  -- can cap the session list, so check the IDs against the independent count.
  , hours AS (
    SELECT applicationId,ts,uniqMerge(count) AS expected,
      groupArraySortedMerge(250)(recentEvents) AS events,
      expected != length(arrayDistinct(arrayMap(e -> e.2, events))) AS truncated
    FROM sw.events_hr_agg
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND name='session_start'
      AND ts >= toDateTime('__START__ 00:00:00','Europe/Paris') AND ts < toDateTime('__END__ 00:00:00','Europe/Paris') AND ts < now()
    GROUP BY applicationId,ts
  ),
  sessions AS (
    SELECT applicationId AS app,JSONExtractString(event.7,'vendorId') AS device,
      event.4 AS uid, event.5 AS started, toDate(started,'Europe/Paris') AS active_day,
      truncated
    FROM hours ARRAY JOIN events AS event
  ),
  -- Returning devices can predate the dashboard's 60-day install history.
  history AS (
    SELECT applicationId,appUserId,
      coalesce(nullIf(anyIf(value,key='country' AND ts >= floor_ts - INTERVAL 1 DAY),''),
        nullIf(anyIf(value,key='ipCountry' AND ts >= floor_ts - INTERVAL 1 DAY),''),
        nullIf(anyIf(value,key='country' AND ts < floor_ts),''),anyIf(value,key='ipCountry' AND ts < floor_ts)) AS country,
      anyIf(value,key='acquisition_source' AND ts >= floor_ts - INTERVAL 1 DAY) AS src,
      lower(trim(anyIf(value,key='apple_search_ads_attribution' AND ts >= floor_ts - INTERVAL 1 DAY)))='true' AS recent_apple,
      lower(trim(anyIf(value,key='acquisition_source' AND ts < floor_ts)))!='meta'
        AND lower(trim(anyIf(value,key='apple_search_ads_attribution' AND ts < floor_ts)))='true' AS old_apple
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0 AND ts < cutoff_ts
      AND key IN ('country','ipCountry','acquisition_source','apple_search_ads_attribution')
    GROUP BY applicationId,appUserId
  ),
  activity AS (
    SELECT s.app AS app,s.device AS device,s.active_day AS active_day,
      if(notEmpty(p.device),p.country,upper(h.country)) AS country,
      if(notEmpty(p.device),p.channel='apple',if(notEmpty(h.src),lower(trim(h.src))!='meta' AND h.recent_apple,
        h.recent_apple OR h.old_apple)) AS apple,
      p.day AS install_day, p.paying AS paying,
      toUnixTimestamp64Milli(s.started) - p.installed_ms AS age_ms,
      s.truncated AS truncated
    FROM sessions s
    LEFT JOIN per_install p ON s.app=p.app AND s.device=p.device
    LEFT JOIN history h ON toUInt64(s.app)=h.applicationId AND s.uid=h.appUserId
  )
SELECT if(app=51393,'ios','android') AS platform,toString(day) AS date,country,
  toUInt32(uniqExactIf(device,day=active_day AND NOT apple AND notEmpty(device))) AS active,
  toUInt32(uniqExactIf(device,day=install_day AND NOT apple AND paying AND age_ms>=604800000 AND age_ms<691200000)) AS paidRetained,
  toUInt32(maxIf(truncated,day=active_day)) AS incomplete
FROM activity
ARRAY JOIN if(paying AND age_ms>=604800000 AND age_ms<691200000, [active_day,install_day], [active_day]) AS day
WHERE day>=toDate('__START__')
GROUP BY app,day,country
ORDER BY day,platform,country LIMIT 50000 FORMAT JSON`;

// Filter after device deduplication. Shortening the attribution lookback can
// change the owner or country of a reinstall. Keep the same transaction ledger.
export function liveCohortSql(historyStart: string, liveSince: string) {
  if (![historyStart, liveSince].every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) || liveSince < historyStart)
    throw Error("Invalid cohort dates");
  return people(false, liveSince).replace("__SINCE__", historyStart) + revenue + "\n" + cohorts;
}

export function reportSql(since: string, sessions?: { start: string; end: string }) {
  const base = people().replace("__SINCE__", since);
  return (
    base + (sessions ? payers : revenue) +
    "\n" +
    (sessions ? activity.replaceAll("__START__", sessions.start).replace("__END__", sessions.end) : cohorts)
  );
}

// Use the same device, store ledger and eight-day net proceeds as the acquisition
// report. For Reels also exclude any non-organic source and any tagged campaign.
export function reelProceedsSql(since: string, until: string, countries: string[]) {
  if (![since, until].every((date) => /^\d{4}-\d{2}-\d{2}$/.test(date)) ||
      !countries.length || !countries.every((country) => /^[A-Z]{2}$/.test(country)))
    throw Error("Invalid Reel cohort");
  return people(true).replace("__SINCE__", since) + revenue + `
SELECT if(app=51393,'ios','android') AS platform,country,
  toUInt32(count()) AS installs, toUInt32(sum(missing_usd)) AS missingMoney,
  toFloat64(sum(net_usd)) AS net
FROM per_install
WHERE day < toDate('${until}') AND country IN ('${countries.join("','")}')
GROUP BY app,country ORDER BY country,platform FORMAT JSON`;
}
