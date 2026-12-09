import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { versyReleaseAttribute } from "./versy-release-assignment";
import { loadVersyReleaseAttributes } from "./versy-release-attributes";
import { buildWidgetGuideReport, widgetGuideEnrollments, WIDGET_GUIDE_EXPERIMENT } from "./versy-widget-guide-experiment";
import { loadVersyExposureTransactions } from "./versy-release-experiment-queries";
import { DAY_8_MS } from "./version-cohort-conversions";

export async function getVersyWidgetGuideReport() {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) return buildWidgetGuideReport([], Date.now(), "setup_required");

  return analyticsSnapshot(`${WIDGET_GUIDE_EXPERIMENT}:superwall:d8-v1`, async () => {
    const asOf = Date.now();
    try {
      const attributes = await loadVersyReleaseAttributes([versyReleaseAttribute(WIDGET_GUIDE_EXPERIMENT)], key);
      const mature = widgetGuideEnrollments(attributes, asOf).filter(({ enrolledAt }) => enrolledAt + DAY_8_MS <= asOf);
      const transactions = await loadVersyExposureTransactions(mature, asOf, key).catch((error: unknown) => {
        console.error("tap_and_swipe.versy_widget_guide_revenue_failed", {
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      });
      return buildWidgetGuideReport(attributes, asOf, undefined, transactions);
    } catch (error) {
      console.error("tap_and_swipe.versy_widget_guide_experiment_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return buildWidgetGuideReport([], asOf, "unavailable");
    }
  }, { maxAgeMs: 120_000 });
}
