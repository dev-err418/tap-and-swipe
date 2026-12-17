import type { D1Database } from "@cloudflare/workers-types";
import { mergeMinutes } from "../../lib/versy-content/coverage";
import type { Installs } from "../../lib/versy-content/impact";

type Report = { start: number; end: number; counts: string };

// Each report includes almost seven days of revised counts. Take the last report
// from each day plus the first after a gap, and preserve the actual coverage.
export async function readReports(radar: D1Database) {
  const { results } = await radar
    .prepare(
      `WITH slots AS (
   SELECT slot,start,end,lag(end) OVER (ORDER BY slot) AS prior,
          max(slot) OVER (PARTITION BY slot / 4) AS latest FROM reports
 ) SELECT reports.start,reports.end,reports.counts FROM reports JOIN slots USING(slot)
 WHERE slots.slot=slots.latest OR slots.prior IS NULL OR slots.start>slots.prior
 ORDER BY reports.slot`,
    )
    .all<Report>();
  let previous: Installs | undefined;
  for (const { start, end, counts } of results)
    previous = mergeMinutes(previous, { start, end, counts: JSON.parse(counts) });
  return previous;
}
