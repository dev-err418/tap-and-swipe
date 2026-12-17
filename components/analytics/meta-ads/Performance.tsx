import { Fragment, useState } from "react";
import { ArrowRight, Clock3 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Table, TableHead, TableHeader, TableRow, TableBody, TableCell } from "@/components/ui/table";
import { bestValues } from "../best-values";
import { change, measures, type Line, type Metric, type Report, type Totals } from "@/lib/meta-ads/report";

const summary = ["roas", "dau", "paidRetentionD7", "appu"] as const;
const fields = ["roas", "cpi", "startCost", "appu", "spend", "net", "trialCost"] as const;
const labels: Record<Metric, [string, string]> = {
  roas: ["ROAS", "Net proceeds divided by Meta spend. The dashed line marks 1×, where net equals spend."],
  dau: [
    "DAU",
    "Average daily active devices in ad markets, including returning users. Each app and device counts once per Paris day.",
  ],
  paidRetentionD7: [
    "Paid D7 retention",
    "Share of users paid by the end of day 7 who started a session 168 to under 192 hours after install. Includes upfront payments and converted trials.",
  ],
  appu: ["APPU", "Average proceeds per user including non-payers"],
  cpi: ["CPI", "Spend per install"],
  startCost: [
    "CPC",
    "Cost per initial conversion · Spend divided by installs with a trial start or upfront subscription",
  ],
  trialCost: ["Cost / trial", "Spend divided by unique trial starters"],
  spend: ["Spend", "Meta spend"],
  net: [
    "Net",
    "Actual proceeds through 192 hours, including upfront charges, trial billings, renewals and refunds at the install day’s ECB rate",
  ],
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

const colors = {
  roas: "var(--muted-foreground)",
  dau: "var(--chart-1)",
  paidRetentionD7: "var(--chart-2)",
  appu: "var(--chart-3)",
};
export function Blended({ data }: { data: Report }) {
  const previous = data.previousTotal;
  return (
    <>
      <div className="pp-grid">
        {summary.map((field) => {
          const prior = previous ? measures(previous)[field] : null;
          const diff = change(measures(data.total)[field], prior);
          const peak = Math.max(0, ...data.daily.map((d) => Math.abs(measures(d.numbers)[field] ?? 0)));
          return (
            <Card key={field} className="pp-card gap-0 py-0 shadow-none ring-0">
              <div className="pp-metric">
                <span className="pp-line" title={labels[field][1]}>
                  <i style={{ background: colors[field] }} />
                  {labels[field][0]}
                </span>
                <strong>{text(field, data.total)}</strong>
                <span>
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
                </span>
                <span className="pp-chart gap-0.5">
                  {data.daily.map((day) => {
                    const v = measures(day.numbers)[field];
                    const value = text(field, day.numbers);
                    return (
                      <span
                        key={day.id}
                        title={day.name + " · " + labels[field][0] + " " + value}
                        style={{
                          height: v ? Math.max(4, (Math.abs(v) / peak) * 56) : 1,
                          background: v ? (v < 0 ? "var(--pp-down)" : colors[field]) : "var(--border)",
                        }}
                      >
                        {v != null && <span className="ads-label">{value}</span>}
                      </span>
                    );
                  })}
                </span>
              </div>
            </Card>
          );
        })}
      </div>
      <Warnings data={data} />
    </>
  );
}

// A reference line for return on spend. This is a ratio, so no experiment uncertainty curve applies.
function ReturnBar({ value, extent }: { value: number | null; extent: number }) {
  const offset = value == null ? 0 : ((value - 1) / extent) * 196;
  const title =
    value == null
      ? "ROAS unavailable"
      : value.toFixed(2) + "× ROAS · The center line marks 1× net proceeds per euro spent";
  return (
    <div className="pp-lift ads-return" title={title}>
      <svg aria-hidden="true" viewBox="0 0 400 28" preserveAspectRatio="none">
        <path d="M0 14H400" stroke="var(--pp-track)" strokeWidth="2" />
        <rect
          x={200 + Math.min(offset, 0)}
          y="9"
          width={Math.abs(offset)}
          height="10"
          rx="3"
          fill={offset < 0 ? "#ed6876" : "#2cbc8b"}
        />
        <path d="M200 0V28" stroke="var(--ring)" strokeDasharray="3 2" vectorEffect="non-scaling-stroke" />
      </svg>
    </div>
  );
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
  function toggleSort(field: Metric) {
    setSort((prev) => (prev?.field !== field ? { field, desc: true } : prev.desc ? { field, desc: false } : null));
  }
  const title = daily ? "Daily breakdown" : "By country";
  const extent = Math.max(
    1,
    ...rows.flatMap((row) => [row, ...row.children]).map((r) => Math.abs((measures(r.numbers).roas ?? 1) - 1)),
  );
  function highlights(group: Line[]) {
    return fields.map((field) =>
      field === "spend"
        ? undefined
        : bestValues(
            group,
            (row) => measures(row.numbers)[field],
            ["cpi", "startCost", "trialCost"].includes(field),
          ),
    );
  }
  const best = highlights(rows);
  function cells(row: Line, highlight: ReturnType<typeof highlights>) {
    const values = measures(row.numbers);
    return fields.map((field, index) => {
      const diff =
        row.previous && (field === "startCost" || field === "trialCost")
          ? change(values[field], measures(row.previous)[field])
          : null;
      return (
        <Fragment key={field}>
          <TableCell className={highlight[index]?.(row)} title={labels[field][1]} data-label={labels[field][0]}>
            {field !== "roas" && (
              <button
                className="ads-sort"
                type="button"
                onClick={() => toggleSort(field)}
                title={labels[field][1] + " · Tap to sort"}
              >
                {labels[field][0]}
                {sort?.field === field && (sort.desc ? " ↓" : " ↑")}
              </button>
            )}
            {text(field, row.numbers)}
            {row.previous && diff != null && (
              <small title={"Change vs " + data.previousRange + " · " + text(field, row.previous)}>
                {delta.format(diff)}
              </small>
            )}
          </TableCell>
          {field === "roas" && (
            <TableCell className="pp-plot">
              <ReturnBar value={values.roas} extent={extent} />
            </TableCell>
          )}
        </Fragment>
      );
    });
  }
  return (
    <Card className="pp-frame pp-register gap-0 py-0">
      <div className="pp-controls">
        <h2>
          <b>{title}</b>
        </h2>
        <span className="pp-meta">{data.range}</span>
      </div>
      {!daily && !settled && <Warnings data={data} />}
      {!data.markets.length ? (
        <div className="pp-list">
          <p>No matching ad markets. Choose another date range.</p>
        </div>
      ) : (
        <div className="pp-results ads-results">
          <Table className="text-xs" aria-label={title}>
            <TableHeader>
              <TableRow>
                <TableHead
                  scope="col"
                  title={
                    daily
                      ? "Paris install dates"
                      : "Meta delivery country and Superwall install country. Includes all countries with spend on either platform."
                  }
                >
                  {daily ? "Install day" : "Country"}
                </TableHead>
                {fields.map((field) => {
                  const dir = sort?.field === field ? (sort.desc ? "descending" : "ascending") : undefined;
                  return (
                    <Fragment key={field}>
                      <TableHead scope="col" aria-sort={dir}>
                        <button
                          type="button"
                          title={labels[field][1] + " · Click to sort"}
                          onClick={() => toggleSort(field)}
                        >
                          {labels[field][0]}
                          {dir && (dir === "ascending" ? " ↑" : " ↓")}
                        </button>
                      </TableHead>
                      {field === "roas" && (
                        <TableHead className="pp-axis" scope="col" aria-label="ROAS relative to 1×">
                          <span>1×</span>
                        </TableHead>
                      )}
                    </Fragment>
                  );
                })}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const expanded = open.includes(row.id);
                const childBest = highlights(row.children);
                return (
                  <Fragment key={row.id}>
                    <TableRow data-state={expanded ? "selected" : undefined}>
                      <TableHead scope="row">
                        {daily ? (
                          <>
                            {row.name}
                            {row.inProgress && <small>In progress</small>}
                          </>
                        ) : (
                          <button
                            className="ads-country"
                            type="button"
                            aria-expanded={expanded}
                            onClick={() =>
                              setOpen(expanded ? open.filter((k) => k !== row.id) : [...open, row.id])
                            }
                          >
                            <ArrowRight size={16} aria-hidden className={expanded ? "rotate-90" : ""} />
                            {row.name}
                          </button>
                        )}
                      </TableHead>
                      {cells(row, best)}
                    </TableRow>
                    {expanded &&
                      row.children.map((c) => (
                        <TableRow key={c.id} className="ads-campaign">
                          <TableHead scope="row" title={c.name + (c.platform ? " · " + c.id : "")}>
                            {c.name.replaceAll(" - Versy", "").replace(/ - (iOS|Android) - /g, " · ")}
                            {c.platform && (
                              <small>
                                {c.platform === "ios" ? "iOS" : "Android"} · {c.id.slice(-6)}
                              </small>
                            )}
                          </TableHead>
                          {cells(c, childBest)}
                        </TableRow>
                      ))}
                  </Fragment>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </Card>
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
    <Card className="pp-frame pp-register gap-0 py-0">
      <div className="pp-controls">
        <h2
          title={
            data.range +
            " · White marks the highest ROAS. Select Last 28 days incl. today for the same markets in the tables."
          }
        >
          <b>Daily ROAS</b>
        </h2>
        <span className="pp-meta">
          <Clock3 size={13} /> In progress
        </span>
      </div>
      <div className="ads-calendar">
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
    </Card>
  );
}
