import { z } from "zod";
import { analyticsSnapshot } from "../analytics-snapshot";
import { parisDay, shift } from "../meta-ads/report";
import { reelProceedsSql } from "../meta-ads/queries";
import { queryVersyCohorts } from "../versy-cohort-query";
import { trackedCountries } from "./markets";
import { hour } from "./model";

const cohort = z.object({
  platform: z.enum(["ios", "android"]),
  country: z.string().refine((code) => trackedCountries.includes(code)),
  installs: z.number().int().positive(),
  missingMoney: z.number().int().nonnegative(),
  net: z.number(),
});
export type Benchmarks = {
  start: string;
  end: string;
  rows: z.infer<typeof cohort>[];
};

export function refreshBenchmarks() {
  return analyticsSnapshot<Benchmarks>(
    "reel-appu-d8-v1-" + trackedCountries.join("-"),
    async () => {
      const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
      if (!key) throw Error("Missing Superwall configuration");
      // Only include full install days with at least 192 hours of follow-up.
      const until = parisDay(Date.now() - 192 * hour);
      const start = shift(until, -28);
      const rows = await queryVersyCohorts(
        key,
        reelProceedsSql(start, until, trackedCountries),
        cohort,
        10000,
      );
      return { start, end: shift(until, -1), rows };
    },
    { maxAgeMs: 6 * hour },
  );
}

export async function readBenchmarks(): Promise<Benchmarks | undefined> {
  const snapshot = await refreshBenchmarks().catch(() => undefined);
  if (!snapshot || snapshot.end < parisDay(Date.now() - 11 * 24 * hour)) return;
  return { start: snapshot.start, end: snapshot.end, rows: snapshot.rows };
}
