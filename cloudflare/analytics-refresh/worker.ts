import { analyticsRefreshJobs, dashboardJobs, type AnalyticsApp } from "../../lib/analytics-refresh-jobs";
import { type BridgeEnvironment, configuredOwner, reviewState } from "./versy-dot-events";

export { VersyDotReviews } from "./versy-dot-events";
const reviewSchedule = "*/5 * * * *";
const dashboardSchedule = "2,12,22,32,42,52 * * * *";
const schedules: Record<string, AnalyticsApp> = {
  "0,30 * * * *": "glow",
  "10,40 * * * *": "poky",
  "20,50 * * * *": "versy",
};

const worker = {
  async fetch(...args: Parameters<typeof import("./versy-dot").serveVersyDot>) {
    const { serveVersyDot } = await import("./versy-dot");
    return serveVersyDot(...args);
  },
  async scheduled(event: { cron: string; scheduledTime?: number }, env: BridgeEnvironment) {
    if (event.cron === reviewSchedule) {
      if (!configuredOwner(env)) return;
      const state = reviewState(env);
      if (!state) throw new Error("Versy review scheduler is not configured");
      const response = await state.fetch("https://versy-dot.internal/due", { method: "POST" });
      await response.arrayBuffer();
      if (!response.ok) throw new Error("Versy review delivery will retry");
      return;
    }
    const dashboard = event.cron === dashboardSchedule;
    const appId = dashboard ? "versy" : schedules[event.cron];
    if (!appId || !env.CRON_SECRET) throw new Error("Analytics scheduler is not configured");
    const origin = new URL(env.ANALYTICS_ORIGIN);
    if (origin.protocol !== "https:") throw new Error("Analytics origin must use HTTPS");
    const url = new URL("/api/cron/analytics-refresh", origin);
    const failures: string[] = [];
    const deadline = Date.now() + (dashboard ? 8 : 13) * 60_000;
    const time = new Date(event.scheduledTime ?? Date.now());
    // The D8 benchmark only contains complete days. Refresh before its six-hour expiry.
    const jobs = dashboard ? dashboardJobs.filter(job => job.kind !== "reel-benchmarks"
      || (time.getUTCMinutes() === 2 && time.getUTCHours() % 4 === 0)) : analyticsRefreshJobs(appId);
    // Sequential requests avoid flooding the analytics providers. Each app refreshes
    // twice an hour, staggered so their expensive query batches rarely overlap.
    for (const job of jobs) {
      try {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error("Schedule exceeded its time budget");
        const response = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.CRON_SECRET}`, "Content-Type": "application/json" },
          body: JSON.stringify(job),
          // Workers supports manual redirects; a 3xx fails response.ok below.
          redirect: "manual",
          signal: AbortSignal.timeout(Math.min(110_000, remaining)),
        });
        // Consume every body, but never log report content or credentials.
        await response.arrayBuffer();
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        console.log("analytics_refreshed", job);
      } catch (error) {
        failures.push(`${job.kind}:${job.period}`);
        console.error("analytics_refresh_failed", { ...job, error: error instanceof Error ? error.message : String(error) });
      }
    }
    if (failures.length) throw new Error(`${appId} refresh failed for ${failures.join(", ")}`);
  },
};

export default worker;
