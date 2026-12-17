"use client";

import { useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Download, Film, Instagram } from "lucide-react";
import { Card } from "@/components/ui/card";
import { short } from "@/lib/product-pulse";
import { activity, stages, type Entry } from "@/lib/versy-content/activity";
import { references, readyToShare, type Studio } from "@/lib/versy-content/model";
import { impact, type Result } from "@/lib/versy-content/impact";
import { Group } from "./DashboardFilters";
import { trackedAccounts } from "@/lib/versy-content/markets";
import { scheduled } from "@/lib/versy-content/schedule";
import { ConversionDetail } from "./ConversionDetail";
import { StudioSchedule } from "./StudioSchedule";
import { PulseActivityCard } from "./PulseActivityCard";
import { date, number, tints, StudioControls, useStudio } from "./StudioControls";

const asset = (id: string) => "/api/content/asset/" + id + ".mp4";

export function ContentStudio({ today }: { today: string }) {
  const filters = useStudio(today, true);
  const { studio, data, metrics, error, checked, items, scope, start, end, unit } = filters;
  const [view, setView] = useState("All");
  const filtered = items.filter(
    (e) =>
      scope === "All languages" ||
      (e.reel
        ? e.reel.language.toUpperCase() === scope
        : data.reels.some((r) => r.source === e.source?.id && r.language.toUpperCase() === scope)),
  );
  const promotions = filtered.filter(
    (e) => e.stage === "Published" && e.reel && readyToShare(e.reel, checked),
  );
  const current = filtered.filter(
    (e) => e.stage !== "Iteration" || !e.reel || (!e.reel.published && !scheduled(e.reel)),
  );
  const queue = current
    .filter((e) => e.reel && !["published", "draft"].includes(e.reel.state))
    .sort((a, b) => a.reel!.at! - b.reel!.at!);
  const visible =
    view === "Queue"
      ? [...promotions, ...queue]
      : (view === "All" ? current : filtered).filter(
          (e) => e.date >= start && e.date <= end && (view === "All" || view === e.stage),
        );
  const scores = useMemo(() => impact(data.reels, metrics.history, metrics.report), [data.reels, metrics]);
  return (
    <>
      <div className="pp-frame pp-overview">
        <StudioControls filters={filters} />
        <div className="pp-grid">
          {stages.map((stage, i) => (
            <PulseActivityCard
              key={stage}
              label={stage}
              tint={tints[i]}
              selected={view === stage}
              choose={() => setView(stage)}
              unit={unit}
              loading={!studio}
              {...activity(filtered, stage, start, end, unit)}
            />
          ))}
        </div>
      </div>
      <StudioSchedule studio={studio} now={checked} scope={scope} />
      {promotions.length > 0 && (
        <div role="status" className="pp-notes cs-status">
          {promotions.map(({ reel: r }) => (
            <p key={r!.id}>
              <b>
                Ready to share · @{r!.handle} · {r!.title}
              </b>{" "}
              · {number(r!.qualified!.views)} views within 24 h ·{" "}
              {r!.permalink ? (
                <a href={r!.permalink} target="_blank" rel="noreferrer">
                  Open trial on Instagram <ArrowUpRight size={12} />
                </a>
              ) : (
                "Confirm in Instagram"
              )}
            </p>
          ))}
        </div>
      )}
      <Card className="pp-frame pp-register gap-0 py-0">
        <div className="pp-controls">
          <Group label="Content list" items={["All", ...stages, "Queue"]} value={view} choose={setView} />
          <span className="pp-meta" aria-live="polite">
            {studio ? `${visible.length} ${visible.length === 1 ? "item" : "items"}` : "Loading…"}
            {view === "Queue" ? " · All dates" : ""}
          </span>
        </div>
        <div className="pp-list">
          {error && (
            <p role="alert">
              Studio unavailable. {studio ? "Showing the last snapshot." : ""} Retrying automatically.
            </p>
          )}
          {!studio && !error && <p role="status">Loading content…</p>}
          {studio && !visible.length && (
            <p>{view === "Queue" ? "Nothing scheduled." : "No content matches these filters."}</p>
          )}
          {visible.map((e) => (
            <ContentRow
              key={e.stage + (e.reel?.id ?? e.source!.id)}
              item={e}
              studio={data}
              score={scores.get(e.reel?.id ?? "")}
            />
          ))}
        </div>
      </Card>
      <div className="pp-notes cs-status">
        {data.reels.some((r) => r.published && !r.media) && (
          <p>Archived views show the last recorded count. Expand a Reel for its capture date.</p>
        )}
        <p>
          {data.accounts.length
            ? data.accounts
                .map(
                  (a) =>
                    "@" + a.handle + " · " + a.zone + " · " + (a.error ?? number(a.followers) + " followers"),
                )
                .join(" / ")
            : trackedAccounts
                .map(
                  (a) =>
                    "@" +
                    a.handle +
                    " · " +
                    a.country +
                    " · " +
                    a.zone +
                    " · " +
                    (studio ? "Read-only tracking" : "Checking connection"),
                )
                .join(" / ")}
        </p>
        <p>
          {studio && (data.enabled ? "Publishing on" : "Publishing off")} · 07:00–22:00 local time · Direct
          through 200 followers · Trial from 201, at least 3 hours apart · Share at 10,000 views within 24 h
        </p>
        <p>
          References{" "}
          {references.map((url) => (
            <a key={url} href={url} target="_blank" rel="noreferrer">
              {url.split("/").pop()} <ArrowUpRight size={12} />
            </a>
          ))}
        </p>
        {metrics.report && <p>First opens through {date(metrics.report.end)} Paris</p>}
      </div>
    </>
  );
}

function ContentRow({ item, studio, score }: { item: Entry; studio: Studio; score?: Result }) {
  const { source, reel: r, stage } = item;
  const [open, setOpen] = useState(false);
  const zone = studio.accounts.find((a) => a.id === r?.account)?.zone;
  const parent = studio.reels.find((o) => o.id === r?.parent);
  const title = r?.title ?? source?.hook;
  const views = r ? r.views : source?.views;
  const checked = r?.sampled ? date(r.sampled, zone) : (source?.checked ?? source?.observed);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <ArrowRight size={16} aria-hidden />
        <b className="flex min-w-0 items-center gap-2 [&>svg]:shrink-0">
          {r?.asset ? <Film size={15} aria-hidden /> : r ? <Instagram size={15} aria-hidden /> : null}
          <span className="truncate" title={title}>
            {title}
          </span>
        </b>
        <span className="pp-platform">
          {r?.language.toUpperCase() ?? new URL(source!.url).hostname.replace("www.", "")}
        </span>
        <span className="pp-goal">{r?.style ?? new URL(source!.url).pathname.split("/")[1]}</span>
        <span className="pp-phase">
          {stage}
          {r && !["published", "draft", "queued"].includes(r.state) ? " · " + r.state : ""}
        </span>
        <span className="pp-eta" title={checked ? "Views checked " + checked : undefined}>
          {views !== undefined ? number(views) + " views" : r?.at ? date(r.at, zone) : ""}
        </span>
        <span>{short(item.date)}</span>
      </summary>
      {open && (
        <div className="pp-detail cs-detail">
          {r?.asset && (
            <video
              controls
              playsInline
              preload="metadata"
              aria-label={r.title}
              src={asset(r.asset) + "#t=0.1"}
            />
          )}
          <div className="cs-info">
            {r && (
              <>
                <b>{r.caption}</b>
                {parent && (
                  <p>
                    Variation of {parent.title} · {parent.style}
                  </p>
                )}
                {r.published && (
                  <p>
                    @{r.handle} · {r.mode ?? "Imported"} · {date(r.published, zone)}
                    {r.shared ? " · Shared " + date(r.shared, zone) : ""}
                  </p>
                )}
                {r.qualified && (
                  <p>
                    Reached 10,000 views · {date(r.qualified.at, zone)} · {number(r.qualified.views)} views at
                    check
                  </p>
                )}
                {r.at && !r.published && (
                  <p>
                    @{r.handle} · {date(r.at, zone)} {zone} · {r.mode}
                  </p>
                )}
                {r.error && <p className="pp-hold">{r.error}</p>}
                {r.master && (
                  <a href={asset(r.master)} download={r.title + "-4K.mp4"}>
                    <Download size={14} />
                    4K master
                  </a>
                )}
                {r.permalink && (
                  <a href={r.permalink} target="_blank" rel="noreferrer">
                    View on Instagram <ArrowUpRight size={14} />
                  </a>
                )}
                {r.published && (
                  <>
                    <p>
                      {r.metricError ||
                        (r.sampled ? "Views checked " + date(r.sampled, zone) : "Awaiting insights")}{" "}
                      · 6 h {number(score?.at6)} · 24 h {number(score?.at24)}
                    </p>
                    <ConversionDetail score={score} country={r.country} />
                  </>
                )}
              </>
            )}
            {source && (
              <>
                <a href={source.url} target="_blank" rel="noreferrer">
                  Format reference · {source.hook} <ArrowUpRight size={14} />
                </a>
                <p>{source.notes}</p>
                <p>
                  {number(source.views)} views on {source.checked ?? source.observed}
                </p>
              </>
            )}
          </div>
        </div>
      )}
    </details>
  );
}
