import { trackedCountries } from "./markets";
import { z } from "zod";
import { hour } from "./model";

// Keep event queries below seven days. Re-read the overlap for delayed attribution.
export const sql = `WITH
  toStartOfMinute(now()) - INTERVAL 15 MINUTE AS stop_ts,
  toStartOfHour(now() - INTERVAL 166 HOUR) AS floor_ts,
  first_opens AS (
    SELECT applicationId, JSONExtractString(meta,'vendorId') AS device,
      min(ts) AS installed, argMin(appUserId,ts) AS uid,
      argMin(JSONExtractString(headers,'Cf-Ipcountry'),ts) AS geo
    FROM sw.events_rep
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0 AND name='first_seen'
      AND ts > toStartOfHour(now() - INTERVAL 167 HOUR) AND ts >= floor_ts AND ts < stop_ts AND ts < now()
      AND notEmpty(device) AND notEmpty(appUserId)
    GROUP BY applicationId,device
  ), attrs AS (
    SELECT applicationId,appUserId,
      anyIf(value,key='acquisition_source') AS src,
      anyIf(value,key='acquisition_campaign_id') AS campaign,
      anyIf(value,key='apple_search_ads_attribution') AS apple,
      coalesce(nullIf(anyIf(value,key='country'),''),anyIf(value,key='ipCountry')) AS reported
    FROM sw.user_attributes_rep FINAL
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0
      AND ts>=now()-INTERVAL 10 DAY AND ts<now()
      AND key IN ('acquisition_source','acquisition_campaign_id','apple_search_ads_attribution','country','ipCountry')
    GROUP BY applicationId,appUserId
  )
SELECT if(i.applicationId=51393,'ios','android') AS platform,
  toUInt32(toUnixTimestamp(toStartOfMinute(installed))) AS stamp,
  toUInt32(toUnixTimestamp(floor_ts)) AS floor_stamp,
  toUInt32(toUnixTimestamp(stop_ts)) AS stop_stamp,
  upper(if(match(reported,'^[A-Za-z]{2}$'),reported,geo)) AS country,
  toUInt32(countIf(lower(trim(src)) IN ('','organic') AND lower(trim(apple))!='true' AND empty(campaign))) AS installs,
  toUInt32(countIf(empty(trim(src)) AND lower(trim(apple))!='true' AND empty(campaign))) AS unknown
FROM first_opens i LEFT JOIN attrs a ON toUInt64(i.applicationId)=a.applicationId AND i.uid=a.appUserId
WHERE country IN (${trackedCountries.map((country) => "'" + country + "'").join(",")})
GROUP BY platform,stamp,country ORDER BY stamp LIMIT 50000 FORMAT JSON`;

export const count = z.object({
  platform: z.enum(["ios", "android"]),
  stamp: z.number().int().multipleOf(60),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .refine((c) => trackedCountries.includes(c)),
  installs: z.number().int().nonnegative(),
  unknown: z.number().int().nonnegative(),
});
export async function fetchFirstOpens(token: string) {
  const response = await fetch("https://api.superwall.com/v2/organizations/25476/query", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "text/plain" },
    body: sql,
    cache: "no-store",
    redirect: "manual",
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw Error("Superwall unavailable · " + response.status);
  const { data, rows, exception } = await response.json();
  if (exception || !rows || rows !== data?.length || rows >= 50000)
    throw Error("Incomplete install coverage");
  const parsed = z.array(count.extend({ floor_stamp: z.number(), stop_stamp: z.number() })).parse(data);
  const start = parsed[0].floor_stamp * 1000,
    end = parsed[0].stop_stamp * 1000;
  if (
    end - start < 165 * hour ||
    end - start > 167 * hour ||
    new Set(parsed.map((c) => c.platform)).size !== 2 ||
    parsed.some((c) => c.stamp * 1000 < start || c.stamp * 1000 >= end || c.unknown > c.installs)
  )
    throw Error("Invalid minute coverage");
  return { start, end, counts: parsed.map((c) => count.parse(c)) };
}
