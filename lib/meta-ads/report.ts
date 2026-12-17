import { parisDatetimeLocalValue, parisDatetimeToDate } from "../app-analytics-time";

export const periods = {
  today: "Today",
  yesterday: "Yesterday",
  week: "Last 7 full days",
  current: "This week",
  previous: "Last week",
  fortnight: "Last 14 full days",
  fourWeeks: "Last 28 days incl. today",
  month: "Last 30 full days",
  mature: "D7 · Last 7 settled days",
};
export type Period = keyof typeof periods;
type Device = "ios" | "android";
export type Platform = Device | "";
type Row = { platform: Device; date: string; country: string };
export type Delivery = Row & { id: string; name: string; spend: number };
export type Cohort = Row & {
  channel: string;
  installs: number;
  starts: number;
  trials: number;
  converted: number;
  paid: number;
  missingMoney: number;
  net: number;
  convertedNet: number;
};
export type Activity = Row & { active: number; paidRetained: number; incomplete: number };
export type Snapshot = {
  time: number;
  historyStart: string;
  rates: Record<string, number>;
  incomplete: string[];
  delivery: Delivery[];
  cohorts: Cohort[];
  activity?: Activity[];
};

// Only countries with delivery can enter a report. Activity outside those
// markets still determines whether each platform-day has complete coverage.
export function dashboardSnapshot(snapshot: Snapshot): Snapshot {
  const markets = new Set(snapshot.delivery.filter(r => r.spend > 0).map(r => r.country));
  const cohorts = snapshot.cohorts.filter(r => r.channel !== "apple" && markets.has(r.country));
  const coverage = new Map<string, Activity>();
  const activity = snapshot.activity?.filter(row => {
    if (markets.has(row.country)) return true;
    const id = row.platform + row.date;
    const other = coverage.get(id) ?? { ...row, country: "", active: 0, paidRetained: 0 };
    other.active += row.active;
    other.incomplete = Math.max(other.incomplete, row.incomplete);
    coverage.set(id, other);
    return false;
  });
  activity?.push(...coverage.values());
  return { ...snapshot, cohorts, activity };
}

const DAY = 86400000;
export const parisDay = (ms: number) => parisDatetimeLocalValue(new Date(ms)).slice(0, 10);
export const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10);
const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const label = (day: string) => short.format(Date.parse(day));
const range = (dates: string[]) =>
  dates.length === 1 ? label(dates[0]) : label(dates[0]) + " – " + label(dates.at(-1)!);
const countries = new Intl.DisplayNames("en", { type: "region" });
function countryName(code: string) {
  if (!/^[A-Z]{2}$/.test(code) || ["XX", "ZZ"].includes(code)) return "Unknown country";
  const flag = String.fromCodePoint(...[...code].map((c) => c.charCodeAt(0) + 127397));
  return flag + " " + countries.of(code);
}

// Calendar days are Paris dates. Billing and retention windows use elapsed hours, even at DST.
const lastSettled = (now: number) => shift(parisDay(now - 8 * DAY), -1);
export function datesFor(now: number, period: Period) {
  const today = parisDay(now);
  const weekday = (new Date(today).getUTCDay() + 6) % 7;
  const [end, count] = (
    {
      today: [today, 1],
      yesterday: [shift(today, -1), 1],
      week: [shift(today, -1), 7],
      current: [today, weekday + 1],
      previous: [shift(today, -weekday - 1), 7],
      fortnight: [shift(today, -1), 14],
      fourWeeks: [today, 28],
      month: [shift(today, -1), 30],
      mature: [lastSettled(now), 7],
    } as const
  )[period];
  return Array.from({ length: count }, (_, i) => shift(end, i + 1 - count));
}

function empty() {
  return {
    spend: 0,
    booked: 0,
    firstPayments: 0,
    starts: 0,
    installs: 0,
    trials: 0,
    paid: 0,
    converted: 0,
    organic: 0,
    missingMoney: false,
    missingSpend: false,
    dau: null as number | null,
    paidRetentionD7: null as number | null,
  };
}
export type Totals = ReturnType<typeof empty>;
function sum(a: Totals, b: Totals) {
  for (const k of [
    "spend",
    "booked",
    "firstPayments",
    "starts",
    "installs",
    "trials",
    "paid",
    "converted",
    "organic",
  ] as const)
    a[k] += b[k];
  a.missingMoney ||= b.missingMoney;
  a.missingSpend ||= b.missingSpend;
  return a;
}
export function measures(n: Totals) {
  const net = n.missingMoney ? null : n.booked;
  const cost = (count: number) => (!n.missingSpend && n.spend > 0 && count > 0 ? n.spend / count : null);
  return {
    roas: !n.missingSpend && n.spend > 0 && net != null ? net / n.spend : null,
    dau: n.dau,
    paidRetentionD7: n.paidRetentionD7,
    appu: n.installs && net != null ? net / n.installs : null,
    cpi: cost(n.installs),
    startCost: cost(n.starts),
    trialCost: cost(n.trials),
    spend: n.spend,
    net,
  };
}
export type Metric = keyof ReturnType<typeof measures>;
export function change(current: number | null, previous: number | null) {
  return current != null && previous != null && previous > 0 ? current / previous - 1 : null;
}
export type Line = {
  id: string;
  name: string;
  numbers: Totals;
  children: Line[];
  platform?: Platform;
  previous?: Totals;
  inProgress: boolean;
};
function line(id: string, name: string, numbers = empty(), inProgress = false): Line {
  return { id, name, numbers, children: [], inProgress };
}
const order = (a: Line, b: Line) =>
  b.numbers.spend - a.numbers.spend || b.numbers.installs - a.numbers.installs || a.id.localeCompare(b.id);

function addActivity(total: Totals, dates: string[], markets: Set<string>, rows: Activity[], platform: Platform) {
  if (!markets.size) return;
  const devices = platform ? [platform] : ["ios", "android"];
  const covered = new Set(rows.filter((r) => r.active > 0).map((r) => r.platform + r.date));
  for (const r of rows) if (r.incomplete) covered.delete(r.platform + r.date);
  const hasDay = (day: string) => devices.every((os) => covered.has(os + day));
  const selected = rows.filter(
    (r) => devices.includes(r.platform) && dates.includes(r.date) && markets.has(r.country),
  );
  if (dates.every(hasDay)) total.dau = selected.reduce((n, r) => n + r.active, 0) / dates.length;
  if (!total.paid || selected.some((r) => r.paidRetained == null)) return;
  const midnight = (day: string) => parisDatetimeToDate(day + "T00:00").getTime();
  const first = parisDay(midnight(dates[0]) + 7 * DAY);
  const last = parisDay(midnight(shift(dates.at(-1)!, 1)) + 8 * DAY - 1);
  for (let d = first; d <= last; d = shift(d, 1)) if (!hasDay(d)) return;
  const retained = selected.reduce((n, r) => n + r.paidRetained, 0);
  if (retained <= total.paid) total.paidRetentionD7 = retained / total.paid;
}

export function report(snapshot: Snapshot, period: Period, platform: Platform) {
  const dates = datesFor(snapshot.time, period);
  const prior = dates.map((d) => shift(d, period === "current" ? -7 : -dates.length));
  const settled = lastSettled(snapshot.time);
  // Determine markets across both platforms before filtering the delivery and installs.
  const marketsFor = (days: string[]) =>
    new Set(snapshot.delivery.filter((r) => days.includes(r.date) && r.spend > 0).map((r) => r.country));
  const markets = marketsFor(dates),
    previousMarkets = marketsFor(prior);
  const days = new Map(dates.map((d) => [d, line(d, label(d), empty(), d > settled)]));
  const names = new Map(snapshot.delivery.map((r) => [r.id, r.name]));
  const countries = new Map<string, Line>(),
    previous = new Map<string, Totals>();
  const spendDays = new Map<string, Set<string>>();
  const total = empty(),
    priorTotal = empty();
  const incomplete = new Set(snapshot.incomplete);

  function record(r: Row, id: string, n: Totals) {
    if (platform && platform !== r.platform) return;
    if (prior.includes(r.date) && previousMarkets.has(r.country)) {
      previous.set(r.country, sum(previous.get(r.country) ?? empty(), n));
      sum(priorTotal, n);
    } else {
      const day = days.get(r.date);
      if (!day || !markets.has(r.country)) return;
      sum(total, n);
      sum(day.numbers, n);
      const market = countries.get(r.country) ?? line(r.country, countryName(r.country));
      countries.set(r.country, market);
      sum(market.numbers, n);
      let child = market.children.find((c) => c.id === id);
      if (!child) {
        const name =
          id === "organic"
            ? "Organic / unattributed"
            : id === "unknown"
              ? "Meta · no campaign ID"
              : (names.get(id) ?? "Meta · " + id);
        child = line(id, name);
        market.children.push(child);
      }
      if (id !== "organic" && id !== "unknown") child.platform = r.platform;
      sum(child.numbers, n);
    }
    if (n.spend > 0) spendDays.set(r.country, (spendDays.get(r.country) ?? new Set()).add(r.date));
  }
  for (const r of snapshot.delivery) {
    record(r, r.id, { ...empty(), spend: r.spend, missingSpend: incomplete.has(r.date + "/" + r.id) });
  }
  for (const r of snapshot.cohorts) {
    if (r.channel === "apple") continue;
    const rate = snapshot.rates[r.date];
    record(r, r.channel, {
      ...empty(),
      installs: r.installs,
      starts: r.starts,
      trials: r.trials,
      paid: r.paid,
      converted: r.converted,
      organic: r.channel === "organic" ? r.installs : 0,
      missingMoney: r.missingMoney > 0 || !(rate > 0),
      booked: rate > 0 ? r.net / rate : 0,
      firstPayments: rate > 0 ? r.convertedNet / rate : 0,
    });
  }
  if (period === "mature" && snapshot.activity) {
    addActivity(total, dates, markets, snapshot.activity, platform);
    for (const day of days.values()) addActivity(day.numbers, [day.id], markets, snapshot.activity, platform);
    addActivity(priorTotal, prior, previousMarkets, snapshot.activity, platform);
  }
  const hasHistory = prior[0] >= snapshot.historyStart && previousMarkets.size > 0;
  const rows = [...countries.values()].sort(order);
  for (const row of rows) {
    row.children.sort(order);
    const prev = previous.get(row.id);
    if (
      hasHistory &&
      period !== "today" &&
      period !== "current" &&
      !row.numbers.missingSpend &&
      !prev?.missingSpend &&
      spendDays.get(row.id)?.size === dates.length + prior.length
    )
      row.previous = prev;
  }
  const daily = [...days.values()];
  const weeks: Line[] = [];
  for (let i = 0; i + 7 <= daily.length; i += 7) {
    const children = daily.slice(i, i + 7);
    const numbers = children.reduce((t, d) => sum(t, d.numbers), empty());
    weeks.push({
      ...line(
        children[0].id,
        range(dates.slice(i, i + 7)),
        numbers,
        children.some((d) => d.inProgress),
      ),
      children,
    });
  }
  return {
    range: range(dates),
    previousRange: range(prior),
    total,
    previousTotal: hasHistory ? priorTotal : undefined,
    markets: rows,
    daily,
    weeks,
    mature: dates.at(-1)! <= settled,
  };
}
export type Report = ReturnType<typeof report>;
