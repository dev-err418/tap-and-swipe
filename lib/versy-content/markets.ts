import type { Account } from "./model";

// Every language needs an explicit target market. Never infer a country from
// viewer location, device locale or a country that shares the language.
const targets: Readonly<Record<string, string>> = { fr: "FR", es: "ES" };
export function matchesMarket(language?: string, country?: string) {
  return !!language && !!country && Object.hasOwn(targets, language) && targets[language] === country;
}

// Public account metadata only. Read-only collection is separate from the
// publishing connections. New accounts require a verified ID and handle.
export const trackedAccounts: readonly Account[] = [
  { id: "17841462956655740", handle: "versy.bible.app", language: "fr", country: "FR", zone: "Europe/Paris" },
];
for (const account of trackedAccounts) {
  if (
    !matchesMarket(account.language, account.country) ||
    !/^\d+$/.test(account.id) ||
    !/^[a-z0-9._]+$/.test(account.handle)
  )
    throw Error("Invalid tracking market");
}
export const trackedCountries = [...new Set(trackedAccounts.map((a) => a.country))];

// France had no Android ad delivery during the launch. The seven full days
// before Dec 9, 09:00 Paris had 26 non-paid first opens. Preserve the observed
// UTC six-hour buckets after raw minutes expire. Review if acquisition changes.
const androidFrance = {
  from: Date.UTC(2026, 11, 9, 8) / 60000,
  priorWeek: [1, 8, 6, 11],
};

export function androidBackground(country: string, utcMinute: number) {
  if (country !== "FR" || utcMinute < androidFrance.from) return;
  const block = Math.floor((utcMinute % 1440) / 360);
  return androidFrance.priorWeek[block] / (7 * 360);
}
