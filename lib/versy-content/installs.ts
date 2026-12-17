import { z } from "zod";
import { analyticsSnapshot } from "../analytics-snapshot";
import { hour } from "./model";

// Same app ids and device identity as Meta ads. Only complete UTC hours from
// the raw first_seen window. Keep unknown paid sources out of the denominator.
export const sql = `WITH
  toStartOfHour(now()) AS stop_ts,
  first_opens AS (
    SELECT applicationId, JSONExtractString(meta,'vendorId') AS device,
      min(ts) AS installed, argMin(appUserId,ts) AS uid,
      argMin(JSONExtractString(headers,'Cf-Ipcountry'),ts) AS geo
    FROM sw.events_rep
    WHERE applicationId IN (51393,58115) AND isSandbox=0 AND isDeleted=0 AND name='first_seen'
      AND ts>toStartOfHour(now()-INTERVAL 167 HOUR) AND ts<stop_ts AND ts<now()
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
  toUInt32(toUnixTimestamp(toStartOfHour(installed))) AS stamp,
  upper(if(match(reported,'^[A-Za-z]{2}$'),reported,geo)) AS country,
  toUInt32(countIf(lower(trim(src)) IN ('','organic') AND lower(trim(apple))!='true' AND empty(campaign))) AS installs
FROM first_opens i LEFT JOIN attrs a ON toUInt64(i.applicationId)=a.applicationId AND i.uid=a.appUserId
WHERE match(country,'^[A-Z]{2}$')
GROUP BY platform,stamp,country ORDER BY stamp LIMIT 50000 FORMAT JSON`;

export function readInstalls() {
  return analyticsSnapshot(
    "versy-content-first-opens-v1",
    async () => {
      const token = process.env.SUPERWALL_VERSY_API_KEY?.trim();
      if (!token) throw Error("Missing Superwall configuration");
      const now = Date.now();
      const response = await fetch("https://api.superwall.com/v2/organizations/25476/query", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "text/plain" },
        body: sql,
        cache: "no-store",
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) throw Error("Superwall unavailable · " + response.status);
      const { data, rows, exception } = await response.json();
      if (
        exception ||
        !rows ||
        rows !== data?.length ||
        rows >= 50000 ||
        Math.floor(Date.now() / hour) !== Math.floor(now / hour)
      )
        throw Error("Incomplete install coverage");
      const counts = z
        .array(
          z.object({
            platform: z.enum(["ios", "android"]),
            stamp: z.number(),
            country: z.string(),
            installs: z.number().int().nonnegative(),
          }),
        )
        .parse(data);
      const end = Math.floor(now / hour) * hour;
      return { start: end - 166 * hour, end, counts };
    },
    { maxAgeMs: 900000 },
  );
}
