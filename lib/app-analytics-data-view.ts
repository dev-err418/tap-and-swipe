import type { MobileAppAnalytics } from "./mobile-app-analytics";
import { DEFAULT_APP_LANGUAGE, marketKey } from "./analytics-markets";
import { buildUserJourney, userJourneyDefinition, type UserJourneyReport } from "./user-journey";
import { VERSY_WIDGET_LEARN_VARIANT } from "./versy-onboarding-routes";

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
  const emptyLearn = buildUserJourney(definition, []).variants.find(({ key }) => key === VERSY_WIDGET_LEARN_VARIANT)!;
  const withLearn = (journey: UserJourneyReport | null): UserJourneyReport | null => {
    if (!journey || (journey.status !== "ready" && journey.status !== "empty")) return journey;
    if (journey.variants.some(({ key }) => key === VERSY_WIDGET_LEARN_VARIANT)) {
      return { ...journey, note: definition.note };
    }
    const variants = [...journey.variants];
    const firstScroll = variants.findIndex(({ family }) => family === "Bible Scroll");
    variants.splice(firstScroll < 0 ? variants.length : firstScroll, 0, emptyLearn);
    return { ...journey, variants, note: definition.note };
  };
  const countryComparisons = report.countryComparisons;
  return {
    // Older compact snapshots included a separate Learn card.
    experiments: [],
    userJourney: report.userJourney ? withLearn(report.userJourney) : report.userJourney,
    countryComparisons: countryComparisons ? {
      ...countryComparisons,
      slices: Object.fromEntries(Object.entries(countryComparisons.slices).map(([country, slice]) =>
        [country, { ...slice, userJourney: withLearn(slice.userJourney) }])),
    } : undefined,
  };
}
