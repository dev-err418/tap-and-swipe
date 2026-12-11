import { timingSafeEqual } from "node:crypto";
import { getVersyAnalyticsChecks } from "@/lib/versy-analytics-checks";
import { getMobileAppById, querySuperwall } from "@/lib/mobile-app-analytics";
import { getVersyMetaRoas } from "@/lib/versy-meta-roas-server";
import { getVersyProductReport } from "@/lib/versy-product-queries";
import { getVersyReleaseReport } from "@/lib/versy-release-experiment-queries";
import { getVersyWidgetGuideReport } from "@/lib/versy-widget-guide-experiment-queries";
import { getVersyPaywallPlacements } from "@/lib/versy-paywall-placement-queries";
import { versyExperimentHistory } from "@/lib/versy-experiment-history";
import { buildVersySuperwallQuery } from "@/lib/versy-dot-superwall";
import { buildVersyNoteQuery } from "@/lib/versy-dot-note-query";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const periods = ["day", "yesterday", "3days", "week", "month", "all"] as const;
type Period = typeof periods[number];

function response(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const actual = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

async function readVersySuperwall(sql: string) {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) throw new Error("Versy Superwall is not configured");
  return querySuperwall<Record<string, unknown>>(sql, 25476, key);
}

async function analytics(input: Record<string, unknown>) {
  const { report, platform, period } = input;
  if ((platform !== "ios" && platform !== "android") || !(periods as readonly unknown[]).includes(period)) {
    return response({ error: "Select an iOS or Android platform and a valid period." }, 400);
  }
  const window = period as Period;
  if (report === "product") return response(await getVersyProductReport(window, platform));
  if (report === "roas") return response(await getVersyMetaRoas());
  if (report === "paywall_placements" && platform === "ios") return response(await getVersyPaywallPlacements());
  if (report === "release_tests" && platform === "ios") return response(await getVersyReleaseReport());
  if (report === "widget_guide" && platform === "ios") return response(await getVersyWidgetGuideReport());
  if (report === "archived_release_tests" && platform === "ios") return response(versyExperimentHistory);
  if (report !== "experiments" && report !== "overview" && report !== "onboarding_tests") {
    return response({ error: "This report is unavailable for the selected platform." }, 400);
  }

  const app = await getMobileAppById(window, "versy", { platform, sessions: false, includeReports: report !== "overview" });
  const metadata = { platform, period, snapshotUpdatedAt: app.snapshotUpdatedAt, cohortDataAvailable: app.cohortDataAvailable };
  if (report === "experiments") return response({ ...metadata, experiments: app.experiments });
  if (report === "onboarding_tests") return response({
    ...metadata, userJourney: app.userJourney, yearlyPrice: app.yearlyPriceComparison,
    paywallRulesAndNote: app.versyPaywallComparison, noteHistory: app.paywallFlowComparison,
  });
  return response({
    ...metadata, installs: app.downloads, paid: app.paid, revenueCents: app.revenueCents,
    trend: app.trend, countries: app.countries, plans: app.plans, retention: app.retention,
  });
}

export async function POST(request: Request) {
  if (!authorized(request)) return response({ error: "Unauthorized" }, 401);
  const input = await request.json().catch(() => null);
  if (!input || typeof input !== "object" || Array.isArray(input)) return response({ error: "Invalid request" }, 400);
  try {
    switch (input.kind) {
      case "plan": return response(getVersyAnalyticsChecks(Date.now()));
      case "report": return await analytics(input);
      case "note": {
        const sql = buildVersyNoteQuery(input.from, input.to);
        if (!sql) return response({ error: "Provide valid Paris enrollment dates spanning at most 90 days." }, 400);
        return response({ dateBasis: "Paris enrollment date, exclusive end", rows: await readVersySuperwall(sql) });
      }
      case "query": {
        const query = buildVersySuperwallQuery(input);
        if (!query) return response({ error: "Invalid Superwall view, period, country, or grouping." }, 400);
        return response({ platform: query.platform, view: query.view, dateBasis: "UTC event date, exclusive end",
          rows: await readVersySuperwall(query.sql) });
      }
      default: return response({ error: "Unknown Versy analytics request" }, 400);
    }
  } catch {
    return response({ error: "Versy analytics is temporarily unavailable." }, 502);
  }
}
