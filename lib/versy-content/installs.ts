import { z } from "zod";
import { readFile, mkdir, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { analyticsSnapshot, analyticsSnapshotDirectory } from "../analytics-snapshot";
import type { Installs } from "./impact";
import { mergeMinutes } from "./coverage";
export { mergeMinutes } from "./coverage";
import { hour } from "./model";

import { count, fetchFirstOpens } from "./first-opens";
export { sql } from "./first-opens";

const stored = z.object({
  start: z.number(),
  end: z.number(),
  counts: z.array(count),
  coverage: z.array(z.tuple([z.number(), z.number()])),
  countryCoverage: z.record(z.string(), z.array(z.tuple([z.number(), z.number()]))).optional(),
});

const mirrorFile = "versy-reel-radar-cloud.json";
export async function cloudInstalls() {
  const dir = analyticsSnapshotDirectory();
  if (!dir) return;
  const raw = await readFile(join(dir, mirrorFile), "utf8").catch((e) => {
    if (e.code !== "ENOENT") throw e;
  });
  if (raw) return stored.parse(JSON.parse(raw));
}
export async function importInstalls(fresh: Array<Omit<Installs, "coverage">>) {
  const dir = analyticsSnapshotDirectory();
  if (!dir) throw Error("Local snapshot directory required.");
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let previous = await cloudInstalls();
  if (!previous) {
    const raw = await readFile(join(dir, "versy-fr-first-opens-minutes.json"), "utf8").catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
    if (raw) previous = stored.parse(JSON.parse(raw));
  }
  for (const window of fresh) previous = stored.parse(mergeMinutes(previous, window));
  if (!previous || !fresh.length) return;
  const path = join(dir, mirrorFile);
  const tmp = path + "." + randomUUID() + ".tmp";
  await writeFile(tmp, JSON.stringify(previous), { mode: 0o600 });
  await rename(tmp, path);
}
export async function readInstalls() {
  const cloud = await cloudInstalls();
  if (cloud && Date.now() - cloud.end < 2 * hour) return cloud;
  return analyticsSnapshot(
    "versy-content-fr-minute-v2",
    async () => {
      const token = process.env.SUPERWALL_VERSY_API_KEY?.trim();
      if (!token) throw Error("Missing Superwall configuration");
      const fresh = await fetchFirstOpens(token);
      const dir = analyticsSnapshotDirectory();
      if (!dir) return mergeMinutes(undefined, fresh);
      await mkdir(dir, { recursive: true, mode: 0o700 });
      const file = join(dir, "versy-fr-first-opens-minutes.json");
      const prior = await readFile(file, "utf8").catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
      const report = mergeMinutes(prior ? stored.parse(JSON.parse(prior)) : undefined, fresh);
      const tmp = file + "." + randomUUID() + ".tmp";
      await writeFile(tmp, JSON.stringify(report), { mode: 0o600 });
      await rename(tmp, file);
      return report;
    },
    { maxAgeMs: 15 * 60000 },
  );
}
