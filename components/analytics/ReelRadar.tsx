"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Instagram } from "lucide-react";
import { Card } from "@/components/ui/card";
import { short } from "@/lib/product-pulse";
import { parisDate } from "@/lib/versy-content/activity";
import {
  conversion,
  platforms,
  type Platform,
  impact,
  minuteDeltas,
  type Installs,
  type Reading,
  type Result,
} from "@/lib/versy-content/impact";
import { minute, trackingWindow, readyToShare, trialTarget, type Reel } from "@/lib/versy-content/model";
import { ReelBreakdown } from "./ReelBreakdown";
import type { Benchmarks } from "@/lib/versy-content/proceeds";
import { radar, creativeLabels, reelValue } from "@/lib/versy-content/radar";
import { ConversionDetail, formatInstalls, formatRate, formatUSD } from "./ConversionDetail";
import { Group, Picker } from "./DashboardFilters";
import { date, number, tints, StudioControls, useStudio } from "./StudioControls";

const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
function metric(index: number, value?: number, small = false) {
  if (value === undefined) return "—";
  if (index === 2) return formatRate(value);
  if (index === 1) return formatInstalls(value);
  return small || value >= 1000000 ? compact.format(value) : number(value);
}
const filters = ["All Reels", "10k+ views", "Trials", "Ready to share"];
const sorts = ["Most views", "Newest", "Est. conversion", "Est. installs", "Est. APPU", "Est. net $"];

export function ReelRadar({ today, benchmarks }: { today: string; benchmarks?: Benchmarks }) {
  const state = useStudio(today, false, "All time");
  const { data, studio, metrics, error, checked, start, end, unit, scope } = state;
  const [platform, setPlatform] = useState<Platform>("All platforms");
  const [filter, setFilter] = useState(filters[0]);
  const [order, setOrder] = useState(sorts[0]);
  const scores = useMemo(() => impact(data.reels, metrics.history, metrics.report), [data.reels, metrics]);
  const { rows, cards, measured, eligible, matched } = radar(
    data.reels,
    start,
    end,
    unit,
    scope,
    scores,
    platform,
  );
  const values = new Map(
    rows.map((r) => [
      r.id,
      reelValue(conversion(scores.get(r.id), platform), r.country, platform, benchmarks),
    ]),
  );
  const rank = (r: Reel) => {
    if (order === sorts[1]) return r.published!;
    if (order === sorts[2]) return conversion(scores.get(r.id), platform)?.rate ?? -Infinity;
    if (order === sorts[3]) return conversion(scores.get(r.id), platform)?.net ?? -Infinity;
    if (order === sorts[4]) return values.get(r.id)?.appu ?? -Infinity;
    if (order === sorts[5]) return values.get(r.id)?.proceeds ?? -Infinity;
    return r.views ?? -1;
  };
  const visible = rows
    .filter(
      (r) =>
        filter === filters[0] ||
        (filter === filters[1] && (r.views ?? 0) >= trialTarget) ||
        (filter === filters[2] && r.mode === "trial") ||
        (filter === filters[3] && readyToShare(r, checked)),
    )
    .sort((a, b) => rank(b) - rank(a) || b.published! - a.published!);
  return (
    <>
      <div className="pp-frame pp-overview">
        <StudioControls filters={state}>
          <Picker
            label="Install platform"
            items={[...platforms]}
            value={platform}
            choose={(v) => setPlatform(v as Platform)}
          />
        </StudioControls>
        <div className="pp-grid">
          {cards.map(({ label, total, bars, peak }, i) => (
            <Card key={label} className="pp-card gap-0 py-0 shadow-none ring-0">
              <div className="pp-metric">
                <span className="pp-line">
                  <i style={{ background: tints[i] }} />
                  {label}
                </span>
                <strong title={i === 2 ? "Estimated installs per 1,000 matched views" : metric(i, total)}>
                  {metric(i, total)}
                </strong>
                <span>
                  {
                    [
                      measured + " of " + rows.length + " Reels measured",
                      eligible
                        ? "Est. across " + number(eligible) + (eligible === 1 ? " Reel" : " Reels")
                        : "Awaiting matched data",
                      matched
                        ? (total === 0 ? "No lift · " : "Est. · ") + number(matched) + " matched views"
                        : "Awaiting matched data",
                      "At least 10,000 views",
                    ][i]
                  }
                </span>
                <span className="pp-chart" style={{ gap: bars.length > 50 ? 0 : 2 }}>
                  {bars.map(({ date: day, count }) => {
                    const description =
                      (unit === "Week" ? "Week of " : "") +
                      short(day) +
                      " · " +
                      (count === undefined ? "No readings" : metric(i, count));
                    return (
                      <span
                        key={day}
                        role="img"
                        aria-label={description}
                        title={description}
                        style={{
                          height: count ? Math.max(4, (count / peak) * 56) : 1,
                          background: count ? tints[i] : "var(--border)",
                        }}
                      >
                        {count !== undefined && bars.length <= (i === 2 ? 3 : 7) && (
                          <span>{metric(i, count, true)}</span>
                        )}
                      </span>
                    );
                  })}
                </span>
              </div>
            </Card>
          ))}
        </div>
      </div>
      {studio && (
        <>
          <ReelBreakdown rows={rows} scores={scores} platform={platform} benchmarks={benchmarks} />
          <p className="rr-units">
            ‰ = installs per 1,000 matched views.{" "}
            {benchmarks ? (
              <span title={"Install cohorts from " + benchmarks.start + " to " + benchmarks.end}>
                APPU estimates 8-day net proceeds per install by country and platform.
              </span>
            ) : (
              "Net proceeds data unavailable."
            )}
          </p>
        </>
      )}
      <Card className="pp-frame pp-register rr-list gap-0 py-0">
        <div className="pp-controls">
          <Group label="Reels" items={filters} value={filter} choose={setFilter} />
          <Picker label="Sort Reels" items={sorts} value={order} choose={setOrder} />
          <span className="pp-meta" aria-live="polite">
            {studio ? visible.length + " " + (visible.length === 1 ? "Reel" : "Reels") : "Loading…"}
          </span>
        </div>
        <div className="pp-list">
          {error && (
            <p role="alert">
              Couldn’t update Reel radar. {studio && "Showing the last snapshot."} Retrying automatically.
            </p>
          )}
          {!studio && !error && <p role="status">Loading Reels…</p>}
          {studio && !visible.length && <p>No Reels match these filters.</p>}
          {visible.length > 0 && (
            <div className="rr-head" aria-hidden>
              <span>Reel</span>
              <span>Published</span>
              <span>Est. installs</span>
              <span title="Estimated installs per 1,000 matched views">Est. conversion</span>
              <span title="Estimated eight-day net proceeds per install">Est. APPU</span>
              <span title="Estimated eight-day net proceeds in USD">Est. net $</span>
              <span>Views</span>
            </div>
          )}
          {visible.map((r) => (
            <ReelRow
              key={r.id}
              reel={r}
              value={values.get(r.id)}
              platform={platform}
              score={scores.get(r.id)}
              history={metrics.history}
              checked={checked}
              report={metrics.report}
            />
          ))}
        </div>
      </Card>
    </>
  );
}

function ReelRow({
  reel: r,
  value,
  platform,
  score,
  history,
  checked,
  report,
}: {
  reel: Reel;
  value?: ReturnType<typeof reelValue>;
  platform: Platform;
  score?: Result;
  history: Reading[];
  checked: number;
  report?: Installs;
}) {
  const [open, setOpen] = useState(false);
  const estimate = conversion(score, platform);
  const tooltip =
    estimate && score
      ? (estimate.net === 0 ? "No lift · " : "") + number(score.views) + " matched views · " + platform
      : "Insufficient matched data";
  const status = readyToShare(r, checked)
    ? "Ready to share"
    : r.shared
      ? "Shared"
      : r.mode === "trial"
        ? "Trial"
        : r.mode === "direct"
          ? "Direct"
          : "";
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <ArrowRight size={16} aria-hidden />
        <b>
          <Instagram size={15} aria-hidden />
          <span>{r.title.split(/\s+#/)[0]}</span>
          {status && <small>{status}</small>}
        </b>
        <span title={date(r.published!)}>{short(parisDate(r.published!))}</span>
        <span className="rr-installs" title={tooltip}>
          {metric(1, estimate?.net)}
          <span className="rr-label"> est. installs</span>
        </span>
        <span className="rr-rate" title={tooltip}>
          <span className="rr-label">Est. </span>
          {formatRate(estimate?.rate)}
        </span>
        <span className="rr-appu">
          <span className="rr-label">APPU </span>
          {formatUSD(value?.appu)}
        </span>
        <span className="rr-net">
          <span className="rr-label">Est. net </span>
          {formatUSD(value?.proceeds)}
        </span>
        <span className="pp-eta">
          {number(r.views)}
          <span className="rr-label"> views</span>
        </span>
      </summary>
      {open && (
        <div className="pp-detail rr-detail">
          <div>
            <p>
              <b>@{r.handle}</b> · {r.country} · {r.videoStyle ? creativeLabels(r).style : r.style} ·{" "}
              {creativeLabels(r).cta} · {date(r.published!)} Paris
            </p>
            <p>{r.caption}</p>
            <p>
              {r.sampled ? "Views checked " + date(r.sampled) + " Paris" : "Awaiting insights"}
              {r.metricError && " · " + r.metricError}
            </p>
            {r.qualified && <p>Reached 10,000 views by {date(r.qualified.at)} Paris</p>}
            {r.shared && <p>Shared with everyone on {date(r.shared)} Paris</p>}
            {report || r.finalImpact ? (
              <>
                <ConversionDetail score={score} country={r.country} platform={platform} />
                {r.country === "FR" && platform !== "iOS" && (
                  <small>
                    Android uses the week before 9 Dec 2026 as its baseline. Other organic traffic may
                    contribute.
                  </small>
                )}
              </>
            ) : (
              <p>First opens unavailable.</p>
            )}
            {r.permalink && (
              <a href={r.permalink} target="_blank" rel="noreferrer">
                View on Instagram <ArrowUpRight size={14} />
              </a>
            )}
          </div>
          <ReelHistory reel={r} series={history.filter((p) => p.id === r.id)} report={report} />
        </div>
      )}
    </details>
  );
}

function ReelHistory({ reel, series, report }: { reel: Reel; series: Reading[]; report?: Installs }) {
  const [offset, setOffset] = useState(0);
  const expanded = series.flatMap((p) => (p.until ? [p, { ...p, time: p.until }] : [p]));
  // Keep the chart light while retaining full resolution in the table.
  const stride = Math.max(1, Math.ceil(expanded.length / 200));
  const points = expanded.filter((_, i) => i % stride === 0 || i === expanded.length - 1);
  const samples = new Map<number, number>();
  minuteDeltas(reel, series, (m, v) => {
    if (m * minute < reel.published! + trackingWindow) samples.set(m, v);
  });
  const page = Math.min(offset, Math.max(0, Math.ceil(samples.size / 60) - 1));
  const recent = [...samples].reverse().slice(page * 60, page * 60 + 60);
  const country = new Map<number, { ios: number; android: number }>();
  for (const row of report?.counts ?? []) {
    if (row.country !== reel.country) continue;
    const t = row.stamp / 60;
    const bucket = country.get(t) ?? { ios: 0, android: 0 };
    bucket[row.platform] += row.installs;
    country.set(t, bucket);
  }
  return (
    <div className="rr-history">
      <ViewHistory points={points} />
      {!!samples.size && (
        <details>
          <summary>Minute readings · {samples.size.toLocaleString("en-GB")}</summary>
          <p>
            Newly reported views and all organic or unattributed first opens in {reel.country} during the same
            minute. Counts are market totals.
          </p>
          <div className="rr-paging">
            <button
              type="button"
              disabled={(page + 1) * 60 >= samples.size}
              onClick={() => setOffset(page + 1)}
            >
              Older
            </button>
            <button type="button" disabled={!page} onClick={() => setOffset(page - 1)}>
              Newer
            </button>
          </div>
          <div className="rr-scroll">
            <table>
              <thead>
                <tr>
                  <th>Paris</th>
                  <th>Views</th>
                  <th>iOS</th>
                  <th>Android</th>
                </tr>
              </thead>
              <tbody>
                {recent.map(([m, v]) => {
                  const available =
                    report?.coverage.some(([a, b]) => m * minute >= a && m * minute < b) && country.size > 0;
                  return (
                    <tr key={m}>
                      <td>{date(m * minute)}</td>
                      <td>{number(v)}</td>
                      <td>{available ? (country.get(m)?.ios ?? 0) : "—"}</td>
                      <td>{available ? (country.get(m)?.android ?? 0) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

function ViewHistory({ points }: { points: Reading[] }) {
  if (points.length < 2) return <p>View history needs at least two readings.</p>;
  const first = points[0],
    last = points[points.length - 1];
  const peak = Math.max(1, ...points.map((p) => p.views));
  const x = (t: number) => 6 + ((t - first.time) / Math.max(1, last.time - first.time)) * 408;
  const y = (n: number) => 90 - (n / peak) * 83;
  return (
    <figure>
      <figcaption>
        Recorded views · {number(first.views)} → {number(last.views)}
      </figcaption>
      <svg
        viewBox="0 0 420 98"
        role="img"
        aria-label={"Cumulative views from " + date(first.time) + " to " + date(last.time)}
      >
        {[7, 49, 90].map((y) => (
          <path key={y} d={"M6 " + y + "h408"} stroke="var(--border)" />
        ))}
        {points.map(({ time, views }, i) => {
          const prev = points[i - 1];
          return (
            <g key={time}>
              {prev && (
                <line
                  x1={x(prev.time)}
                  y1={y(prev.views)}
                  x2={x(time)}
                  y2={y(views)}
                  stroke="var(--chart-1)"
                  strokeWidth={2}
                  strokeDasharray={time - prev.time > 7200000 ? "4 5" : undefined}
                />
              )}
              <circle cx={x(time)} cy={y(views)} r={2.5} fill="var(--chart-1)">
                <title>
                  {date(time)} · {number(views)} views
                </title>
              </circle>
            </g>
          );
        })}
      </svg>
      <div>
        <span>{date(first.time)}</span>
        <span>{date(last.time)}</span>
      </div>
    </figure>
  );
}
