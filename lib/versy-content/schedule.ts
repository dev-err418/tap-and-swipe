import { day, iso } from "../product-pulse";
import { localTime, type Account, type Reel, type Studio } from "./model";

// The offline dashboard can show the market without a Worker publishing credential.
const frenchAccount: Account = {
  id: "17841462956655740",
  handle: "versy.bible.app",
  zone: "Europe/Paris",
  language: "fr",
  country: "FR",
};

export function scheduled(r: Reel): r is Reel & { at: number } {
  return !!r.at && !r.published && ["queued", "processing", "publishing"].includes(r.state);
}

export function scheduleWeek(studio: Studio, now: number, scope = "All languages") {
  const accounts = studio.accounts.length ? studio.accounts : [frenchAccount];
  return accounts
    .filter((a) => scope === "All languages" || a.language.toUpperCase() === scope)
    .map((account) => {
      const today = localTime(now, account.zone).slice(0, 10);
      const pending = studio.reels
        .filter((r) => r.account === account.id && scheduled(r))
        .sort((a, b) => a.at! - b.at!);
      const days = Array.from({ length: 7 }, (_, i) => {
        const date = iso(Date.parse(today) + i * day);
        return { date, reels: pending.filter((r) => localTime(r.at!, account.zone).startsWith(date)) };
      });
      return { account, days, total: days.reduce((n, d) => n + d.reels.length, 0) };
    });
}
