import { isMobileMoneyEvent } from "./mobile-app-money";
import { marketCountry } from "./analytics-markets";

export type AnalyticsCountryOption = { code: string; proceeds: number };

/** Rank normalized countries by net proceeds. Versy reserves shortcuts for Spain and Brazil. */
export function analyticsCountryOptions(appId: "glow" | "poky" | "versy", countries: { country: string; proceeds: number }[]): AnalyticsCountryOption[] {
  const totals = new Map<string, number>();
  for (const row of countries) {
    const code = marketCountry(row.country);
    if (code !== "unknown" && Number.isFinite(row.proceeds)) {
      totals.set(code, (totals.get(code) ?? 0) + row.proceeds);
    }
  }
  const ranked = [...totals].map(([code, proceeds]) => ({ code, proceeds }))
    .sort((a, b) => b.proceeds - a.proceeds || a.code.localeCompare(b.code));
  if (appId !== "versy") return ranked.slice(0, 3);

  const options = ranked.filter(({ code }) => code !== "US" && code !== "ES").slice(0, 2);
  const usIndex = ranked.findIndex(({ code }) => code === "US");
  options.splice(usIndex >= 0 ? usIndex : options.length, 0, { code: "ES", proceeds: totals.get("ES") ?? 0 });
  if (!options.some(({ code }) => code === "BR")) options.push({ code: "BR", proceeds: totals.get("BR") ?? 0 });
  return options;
}

/** Rank transaction proceeds in the last 30 days, independent of install or UI date filters. */
export function monthlyCountryProceeds(events: {
  country: string; eventTs: number; name: string; netProceeds: number | null;
}[], asOf: number): { country: string; proceeds: number }[] {
  const since = asOf - 30 * 86_400_000;
  const totals = new Map<string, number>();
  for (const event of events) {
    if (event.eventTs < since || event.eventTs >= asOf || !isMobileMoneyEvent(event)
      || event.netProceeds == null || !Number.isFinite(event.netProceeds)) continue;
    const country = marketCountry(event.country);
    if (country === "unknown") continue;
    totals.set(country, (totals.get(country) ?? 0) + event.netProceeds);
  }
  return [...totals].map(([country, proceeds]) => ({ country, proceeds }));
}
