import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { queryPostHog } from "./versy-product-queries";
import { buildWidgetGuideReport, widgetGuideExperimentQuery, WIDGET_GUIDE_EXPERIMENT } from "./versy-widget-guide-experiment";

export async function getVersyWidgetGuideReport() {
  const project = process.env.POSTHOG_VERSY_PROJECT_ID?.trim();
  const key = process.env.POSTHOG_VERSY_READ_KEY?.trim();
  if (!project || !/^\d+$/.test(project) || !key) return buildWidgetGuideReport([], Date.now(), "setup_required");

  return analyticsSnapshot(WIDGET_GUIDE_EXPERIMENT, async () => {
    const asOf = Date.now();
    try {
      const results = await queryPostHog(widgetGuideExperimentQuery(asOf), project, key);
      return buildWidgetGuideReport(results, asOf);
    } catch (error) {
      console.error("tap_and_swipe.versy_widget_guide_experiment_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return buildWidgetGuideReport([], asOf, "unavailable");
    }
  }, { maxAgeMs: 120_000 });
}
