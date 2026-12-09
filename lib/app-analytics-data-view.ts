import type { MobileAppAnalytics } from "./mobile-app-analytics";
import { DEFAULT_APP_LANGUAGE, marketKey } from "./analytics-markets";
import { buildUserJourney, userJourneyDefinition, type UserJourneyReport } from "./user-journey";
import { VERSY_VERSO_VARIANT, VERSY_WIDGET_LEARN_VARIANT } from "./versy-onboarding-routes";

/** Data pages expose all users and their country-picker choices, not every locale intersection. */
export function compactAppDataView(report: MobileAppAnalytics, versyIOS = false): MobileAppAnalytics {
  const language = DEFAULT_APP_LANGUAGE[report.id];
  const countries = ["all", ...(report.countryComparisons?.options.map((option) => option.code) ?? [])];
  const markets = report.markets ? {
    languages: [language], countries: countries.filter((country) => country !== "all"),
    slices: Object.fromEntries(countries.flatMap((country) => {
      const key = marketKey(language, country), slice = report.markets!.slices[key];
      return slice ? [[key, { ...slice, versions: slice.versions.filter((row) => row.version !== "unknown").slice(0, 5) }]] : [];
    })),
  } : undefined;
  // Compatible older snapshots may contain the retired average-cost ROAS estimate.
  const strictRows = (rows: NonNullable<MobileAppAnalytics["appleAdsKeywords"]>["rows"]) => rows.map((row) =>
    row.realizedRoasBasis ? row : { ...row, realizedRoas: null });
  return { ...report, markets,
    ...(versyIOS ? compactVersyJourneys(report) : {}),
    appleAdsKeywords: report.appleAdsKeywords ? { ...report.appleAdsKeywords,
      rows: strictRows(report.appleAdsKeywords.rows),
      countries: Object.fromEntries(Object.entries(report.appleAdsKeywords.countries).map(([country, rows]) => [country, strictRows(rows)])),
    } : report.appleAdsKeywords,
  };
}

function compactVersyJourneys(report: MobileAppAnalytics) {
  const definition = userJourneyDefinition("versy")!;
  const previewRoutes = new Set<string>([VERSY_VERSO_VARIANT, VERSY_WIDGET_LEARN_VARIANT]);
  const emptyRoutes = buildUserJourney(definition, []).variants.filter(({ key }) => previewRoutes.has(key));
  const withCurrentRoutes = (journey: UserJourneyReport | null): UserJourneyReport | null => {
    if (!journey || (journey.status !== "ready" && journey.status !== "empty")) return journey;
    const variants = [...journey.variants];
    for (const route of emptyRoutes) {
      if (variants.some(({ key }) => key === route.key)) continue;
      const firstScroll = variants.findIndex(({ family }) => family === "Bible Scroll");
      variants.splice(firstScroll < 0 ? variants.length : firstScroll, 0, route);
    }
    return { ...journey, variants, note: definition.note };
  };
  const countryComparisons = report.countryComparisons;
  return {
    // Older compact snapshots included a separate Learn card.
    experiments: [],
    userJourney: report.userJourney ? withCurrentRoutes(report.userJourney) : report.userJourney,
    countryComparisons: countryComparisons ? {
      ...countryComparisons,
      slices: Object.fromEntries(Object.entries(countryComparisons.slices).map(([country, slice]) =>
        [country, { ...slice, userJourney: withCurrentRoutes(slice.userJourney) }])),
    } : undefined,
  };
}
