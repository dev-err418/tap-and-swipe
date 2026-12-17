import type { Result } from "./impact";

export type Account = {
  id: string;
  handle: string;
  language: string;
  country: string;
  zone: string;
  followers?: number;
  checked?: number;
  error?: string;
};
export type Source = {
  id: string;
  url: string;
  hook: string;
  views: number;
  observed: string;
  checked?: string;
  notes: string;
};
export const callsToAction = ["lock_screen", "explain", "other", "none"] as const;
export const videoStyles = ["classic", "finn", "courtyard", "pier", "fox_3d", "other"] as const;
export type Reel = {
  finalImpact?: Result;
  cta?: (typeof callsToAction)[number];
  videoStyle?: (typeof videoStyles)[number];
  id: string;
  source: string;
  parent?: string;
  title: string;
  style: string;
  language: string;
  caption: string;
  asset: string;
  master?: string;
  created: number;
  state: "draft" | "queued" | "processing" | "publishing" | "review" | "failed" | "published";
  reservation?: string;
  handle?: string;
  attempted?: number;
  account?: string;
  country?: string;
  at?: number;
  mode?: "trial" | "direct";
  container?: string;
  started?: number;
  published?: number;
  media?: string;
  error?: string;
  permalink?: string;
  shared?: number;
  qualified?: { at: number; views: number };
  views?: number;
  sampled?: number;
  metricError?: string;
};
export type Studio = { accounts: Account[]; sources: Source[]; reels: Reel[]; enabled: boolean };
export const hour = 3600000;
export const minute = 60_000;
export const trackingWindow = 14 * 24 * hour;
export function isTracking(published: number, observed: number) {
  return published <= observed && observed - published < trackingWindow;
}
export const trialTarget = 10000;
export function activeTrial(r: Reel, now: number) {
  return (
    r.state === "published" &&
    r.mode === "trial" &&
    !r.shared &&
    !!r.published &&
    now >= r.published &&
    now - r.published <= 24 * hour
  );
}
export function readyToShare(r: Reel, now: number) {
  return activeTrial(r, now) && !!r.qualified && r.qualified.views >= trialTarget;
}
export const modeFor = (followers: number) => (followers > 200 ? "trial" : "direct");
export const languages = {
  fr: "French",
  es: "Spanish",
  de: "German",
  en: "English",
  it: "Italian",
  pt: "Portuguese",
};
export const references = ["https://www.tiktok.com/@clementblo", "https://www.tiktok.com/@frag.jesus"];

const formatters = new Map<string, Intl.DateTimeFormat>();
export function localTime(t: number, zone: string) {
  let fmt = formatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("sv-SE", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatters.set(zone, fmt);
  }
  return fmt.format(t).replace(" ", "T");
}
export function localInstant(value: string, zone: string) {
  const utc = Date.parse(value + "Z");
  if (!Number.isFinite(utc)) throw Error("Choose a date and time.");
  const offset = (t: number) => Date.parse(localTime(t, zone) + "Z") - t;
  const guess = utc - offset(utc);
  const instant = utc - offset(guess);
  if (localTime(instant, zone) !== value) throw Error("This local time does not exist.");
  return instant;
}
export function inWindow(t: number, zone: string) {
  const h = Number(localTime(t, zone).slice(11, 13));
  return h >= 7 && h < 22;
}
export function nextSlot(account: Account, reels: Reel[], earliest: number, ignore?: string) {
  const trial = account.followers === undefined || modeFor(account.followers) === "trial";
  const reserved: number[] = [];
  for (const r of reels) {
    if (r.account !== account.id || r.id === ignore) continue;
    if (r.state === "published" && r.mode !== "direct" && trial) reserved.push(r.published!);
    if (["processing", "queued", "publishing", "review"].includes(r.state) && r.at) reserved.push(r.at);
  }
  const gap = trial ? 3 * hour : 60000;
  let t = Math.ceil(earliest / 60000) * 60000;
  // Advance in UTC, including on days where a market changes its clocks.
  while (true) {
    const clash = reserved.find((other) => Math.abs(t - other) < gap);
    if (clash !== undefined) t = Math.ceil((clash + gap) / 60000) * 60000;
    else if (!inWindow(t, account.zone)) t += 60000;
    else return t;
  }
}
