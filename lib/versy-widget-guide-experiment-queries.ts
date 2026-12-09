import "server-only";
import { analyticsSnapshot } from "./analytics-snapshot";
import { versyReleaseAttribute } from "./versy-release-assignment";
import { loadVersyReleaseAttributes } from "./versy-release-attributes";
import { buildWidgetGuideReport, WIDGET_GUIDE_EXPERIMENT } from "./versy-widget-guide-experiment";

export async function getVersyWidgetGuideReport() {
  const key = process.env.SUPERWALL_VERSY_API_KEY?.trim();
  if (!key) return buildWidgetGuideReport([], Date.now(), "setup_required");

  return analyticsSnapshot(`${WIDGET_GUIDE_EXPERIMENT}:superwall`, async () => {
    const asOf = Date.now();
    try {
      const attributes = await loadVersyReleaseAttributes([versyReleaseAttribute(WIDGET_GUIDE_EXPERIMENT)], key);
      return buildWidgetGuideReport(attributes, asOf);
    } catch (error) {
      console.error("tap_and_swipe.versy_widget_guide_experiment_failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return buildWidgetGuideReport([], asOf, "unavailable");
    }
  }, { maxAgeMs: 120_000 });
}
