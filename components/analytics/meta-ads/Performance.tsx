import { Fragment, useState } from "react";
import { ChevronRight, Clock3 } from "lucide-react";
import { change, measures, type Line, type Metric, type Report, type Totals } from "@/lib/meta-ads/report";

const summary = ["roas", "dau", "paidRetentionD7", "appu"] as const;
const fields = ["roas", "cpi", "startCost", "appu", "spend", "net", "trialCost"] as const;
const labels: Record<Metric, [string, string]> = {
  roas: ["ROAS", "Booked net divided by spend"],
  dau: [
    "DAU",
    "Average daily active devices in ad markets, including returning users. Each app and device counts once per Paris day.",
  ],
  paidRetentionD7: [
    "Paid D7 retention",
    "Share of users who paid by the end of day 7 and started a session during day 7, among all users who paid by then.",
  ],
  appu: ["APPU", "Average proceeds per user including non-payers"],
  cpi: ["CPI", "Spend per install"],
  startCost: [
    "CPC",
    "Cost per initial conversion · Spend divided by installs with a trial start or upfront subscription",
  ],
  trialCost: ["Cost / trial", "Spend divided by unique trial starters"],
  spend: ["Spend", "Meta spend"],
  net: ["Net", "Actual proceeds through day 7, including upfront charges, trial billings, renewals and refunds"],
};
const currency = (digits: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const euros = currency(0),
  money = currency(2);
const percent = new Intl.NumberFormat("en-IE", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const delta = new Intl.NumberFormat("en-IE", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: "exceptZero",
});
const integer = new Intl.NumberFormat("en-IE", { maximumFractionDigits: 0 });
function text(metric: Metric, n: Totals) {
  const value = measures(n)[metric];
  if (value == null) return "—";
  if (metric === "dau") return integer.format(value);
  if (metric === "paidRetentionD7") return percent.format(value);
  if (metric === "roas") return value.toFixed(2) + "×";
  if (metric === "spend" || metric === "net")
    return euros.format(value) + (metric === "spend" && n.missingSpend ? "*" : "");
  return money.format(value);
}
function Warnings({ data }: { data: Report }) {
  return (
    <>
      {!data.mature && (
        <p className="ads-note">
          <Clock3 size={13} />
          Results are partial. Earlier installs have had longer to convert.
        </p>
      )}
      {data.total.missingSpend && (
        <p className="ads-note">Spend is provisional. Affected costs and returns are hidden.</p>
      )}
      {data.total.missingMoney && (
        <p className="ads-note">Some payments lack proceeds. Affected revenue and returns are hidden.</p>
      )}
    </>
  );
}

export function Blended({ data, showPeriod }: { data: Report; showPeriod: boolean }) {
  const dates = data.range + " vs " + data.previousRange;
  const previous = data.previousTotal;
  return (
    <section>
      <div className="ads-heading">
        <h2>Blended performance</h2>
        <span title="D7 · Last 7 settled days · Paris install dates, including organic and unattributed installs">
          {showPeriod && "D7 · Last 7 settled days · "}
          {dates} · Paris
        </span>
      </div>
      <div className="pp-frame ads-metrics">
        {summary.map((field) => {
          const prior = previous ? measures(previous)[field] : null;
          const diff = change(measures(data.total)[field], prior);
          return (
            <div key={field} title={labels[field][1] + "\n" + dates}>
              {labels[field][0]}
              <strong>{text(field, data.total)}</strong>
              {diff != null && (
                <b
                  className={
                    Math.abs(diff) < 0.0005 ? "" : diff > 0 ? "text-[var(--pp-up)]" : "text-[var(--pp-down)]"
                  }
                >
                  {delta.format(diff)}{" "}
                </b>
              )}
              {previous && prior != null ? "vs " + text(field, previous) : "No comparison"}
            </div>
          );
        })}
      </div>
      <Warnings data={data} />
    </section>
  );
}

function Values({ row, comparison }: { row: Line; comparison: string }) {
  return fields.map((field) => {
    const diff =
      row.previous && (field === "startCost" || field === "trialCost")
        ? change(measures(row.numbers)[field], measures(row.previous)[field])
        : null;
    return (
      <td key={field} title={labels[field][1]}>
        {text(field, row.numbers)}
        {row.previous && diff != null && (
          <small title={"Change vs " + comparison + " · " + text(field, row.previous)}>{delta.format(diff)}</small>
        )}
      </td>
    );
  });
}

export function Breakdown({ data, daily = false, settled }: { data: Report; daily?: boolean; settled: boolean }) {
  const [sort, setSort] = useState<{ field: Metric; desc: boolean } | null>(null);
  const [open, setOpen] = useState<string[]>([]);
  const rows = daily ? [...data.daily].reverse() : [...data.markets];
  if (sort)
    rows.sort((a, b) => {
      const x = measures(a.numbers)[sort.field],
        y = measures(b.numbers)[sort.field];
      if (x == null || y == null) return Number(x == null) - Number(y == null);
      return sort.desc ? y - x : x - y;
    });
  const title = daily ? "Daily breakdown" : "By country";
  return (
    <section>
      <div className="ads-heading">
        <h2>{title}</h2>
        <span>{data.range}</span>
      </div>
      {!daily && !settled && <Warnings data={data} />}
      {!data.markets.length ? (
        <p className="pp-frame p-5">No matching ad markets. Choose another date range.</p>
      ) : (
        <div className="pp-frame ads-table">
          <table aria-label={title}>
            <thead>
              <tr>
                <th scope="col">{daily ? "Install day" : "Country"}</th>
                {fields.map((field) => {
                  const dir = sort?.field === field ? (sort.desc ? "descending" : "ascending") : undefined;
                  return (
                    <th key={field} scope="col" aria-sort={dir}>
                      <button
                        type="button"
                        title={labels[field][1] + " · Click to sort"}
                        onClick={() => setSort(dir === "ascending" ? null : { field, desc: !dir })}
                      >
                        {labels[field][0]}
                        {dir && (dir === "ascending" ? " ↑" : " ↓")}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const expanded = open.includes(row.id);
                return (
                  <Fragment key={row.id}>
                    <tr>
                      <th scope="row">
                        {daily ? (
                          <>
                            {row.name}
                            {row.inProgress && <small>In progress</small>}
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setOpen(expanded ? open.filter((k) => k !== row.id) : [...open, row.id])
                            }
                          >
                            <ChevronRight className={expanded ? "rotate-90" : ""} size={14} />
                            {row.name}
                          </button>
                        )}
                      </th>
                      <Values row={row} comparison={data.previousRange} />
                    </tr>
                    {expanded &&
                      row.children.map((c) => (
                        <tr key={c.id} className="ads-campaign">
                          <th scope="row" title={c.name + (c.platform ? " · " + c.id : "")}>
                            {c.name.replaceAll(" - Versy", "").replace(/ - (iOS|Android) - /g, " · ")}
                            {c.platform && (
                              <small>
                                {c.platform === "ios" ? "iOS" : "Android"} · {c.id.slice(-6)}
                              </small>
                            )}
                          </th>
                          <Values row={c} comparison={data.previousRange} />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
function Tile({ row, opacity, first }: { row: Line; opacity?: number; first?: boolean }) {
  const n = row.numbers;
  const value = text("roas", n);
  const detail = n.missingSpend
    ? "Waiting for Meta spend totals to match"
    : n.missingMoney
      ? "Waiting for complete proceeds"
      : !n.spend
        ? "No ad spend"
        : "Spend " + text("spend", n) + " · Net " + text("net", n);
  const title = row.name + " · ROAS " + value + (row.inProgress ? " · In progress" : "") + "\n" + detail;
  const day = Number(row.id.slice(-2));
  return (
    <div
      aria-label={title}
      role="img"
      title={title}
      className={opacity == null ? "ads-week" : "ads-day"}
      style={
        opacity == null
          ? undefined
          : {
              backgroundColor: "rgb(255 255 255 / " + opacity + ")",
              color: opacity >= 0.39 ? "black" : "light-dark(black,white)",
            }
      }
    >
      {opacity != null && <span>{first || day === 1 ? row.name : day}</span>}
      {row.inProgress && <Clock3 size={12} />}
      <b>{value}</b>
    </div>
  );
}

export function Calendar({ data }: { data: Report }) {
  const values = data.daily.map((d) => measures(d.numbers).roas).filter((v) => v != null);
  const lo = Math.min(...values),
    hi = Math.max(...values);
  return (
    <section>
      <div className="ads-heading">
        <h2
          title={
            data.range +
            " · White marks the highest ROAS. Select Last 28 days incl. today for the same markets in the tables."
          }
        >
          Daily ROAS
        </h2>
        <span>
          <Clock3 size={13} /> In progress
        </span>
      </div>
      <div className="pp-frame ads-calendar">
        <span title="Total net proceeds divided by total spend for the seven dates in each row.">Week avg</span>
        {data.daily.slice(0, 7).map((d) => (
          <span key={d.id}>{weekday.format(Date.parse(d.id))}</span>
        ))}
        {data.weeks.map((week) => (
          <Fragment key={week.id}>
            <Tile row={week} />
            {week.children.map((d) => {
              const v = measures(d.numbers).roas;
              return (
                <Tile
                  key={d.id}
                  row={d}
                  first={d === data.daily[0]}
                  opacity={v == null ? 0 : hi === lo ? 0.5 : (v - lo) / (hi - lo)}
                />
              );
            })}
          </Fragment>
        ))}
      </div>
    </section>
  );
}
