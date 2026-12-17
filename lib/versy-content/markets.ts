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
