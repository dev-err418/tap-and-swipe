"use client";

import { Fragment, use, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { DashboardCard } from "./DashboardCard";
import VersyBlendedRoasChart from "./VersyBlendedRoasChart";
import { buildMatrix, overlapsGap, multiple, type Amounts, type Report } from "@/lib/versy-acquisition-report";
import { cn } from "@/lib/utils";
import { countryFlag } from "@/lib/stats-helpers";
import { marketCountryLabel } from "@/lib/analytics-markets";

const euros = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR" });
const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const metaTime = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
const reviewTime = new Intl.DateTimeFormat("en-GB", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
const label = (day: string) => date.format(Date.parse(day));
const cell = "whitespace-nowrap border-l border-t border-foreground/[0.06] px-3 py-2 text-right tabular-nums";
const sticky = "sticky left-0 z-10 w-[clamp(9rem,32vw,17rem)] min-w-[clamp(9rem,32vw,17rem)] max-w-[clamp(9rem,32vw,17rem)] border-t border-foreground/[0.06] bg-card px-3 py-2 text-left";

export default function DeferredVersyMetaRoas({ report, country }: { report: Promise<Report>; country: string }) {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") router.refresh(); };
    const timer = window.setInterval(refresh, 301000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [router]);
  return <VersyMetaRoasTables report={use(report)} country={country} />;
}

function Matrix({ report, country, weekly }: { report: Report; country: string; weekly: boolean }) {
  const { columns, groups, total } = buildMatrix(report, country, weekly);
  const title = weekly ? "Weekly Meta ROAS" : "Daily Meta ROAS";
  const region = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const anchor = weekly ? columns.at(-1) : columns.findLast(c => !c.pending);
  const anchorDate = anchor?.from;
  useLayoutEffect(() => {
    const element = region.current;
    const target = element?.querySelector<HTMLElement>(`[data-day="${anchorDate}"]`);
    if (!element || !target) return;
    const align = () => { element.scrollLeft += target.getBoundingClientRect().right - element.getBoundingClientRect().left - element.clientWidth - element.clientLeft; };
    align();
    const observer = new ResizeObserver(align);
    observer.observe(element);
    const stop = () => observer.disconnect();
    for (const event of ["wheel", "touchstart", "keydown", "pointerdown"]) element.addEventListener(event, stop, { passive: true });
    return () => {
      stop();
      for (const event of ["wheel", "touchstart", "keydown", "pointerdown"]) element.removeEventListener(event, stop);
    };
  }, [anchorDate, country, groups.length]);

  const campaigns = groups.flatMap(group => group.campaigns);
  const periodHighs = columns.map((column, i) => column.pending ? null :
    Math.max(...campaigns.map(campaign => multiple(campaign.values[i]) ?? -Infinity)));

  function row(name: string, values: Amounts[], metric: "spend" | "proceeds" | "organic" | "roas", options: { id?: string; level?: number; platform?: string; campaign?: boolean } = {}) {
    const { id, level = 0, platform } = options;
    const isRoas = metric === "roas";
    const open = !!id && expanded.has(id);
    return <tr key={id ?? name} className={isRoas ? "font-semibold" : "text-muted-foreground"}>
      <th scope="row" className={`${sticky} ${isRoas ? "font-semibold" : "font-normal"}`} style={{ paddingInlineStart: 12 + 16 * level }}>
        {id ? <button type="button" aria-expanded={open} title={name} className="flex w-full cursor-pointer items-center gap-1.5 text-left hover:text-foreground"
          onClick={() => setExpanded(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; })}>
          <ChevronRight aria-hidden className={`size-3 shrink-0 ${open ? "rotate-90" : ""}`} /><span className="truncate">{name}</span>
        </button> : name}
      </th>
      {values.map((v, i) => {
        const col = columns[i], prior = columns[i - 1];
        const value = isRoas ? multiple(v) : v[metric];
        const shown = value == null ? null : Number(value.toFixed(2));
        const belowTarget = isRoas && !col.pending && shown != null && shown < 1.5;
        const periodWinner = options.campaign && value != null && value === periodHighs[i];
        const previous = i ? multiple(values[i - 1]) : null;
        const delta = weekly && isRoas && prior && !col.pending && !prior.pending && !overlapsGap(col, platform) && !overlapsGap(prior, platform)
          && previous != null && previous > 0 && value != null ? Number(((value / previous - 1) * 100).toFixed(1)) : null;
        return <td key={col.from} title={periodWinner ? `Highest campaign ROAS for this ${weekly ? "week" : "day"}` : undefined}
          className={cn(cell, col.pending && "analytics-hatched", (periodWinner || belowTarget) && "text-analytics-highlight", periodWinner && "bg-analytics-highlight-bg")}>{delta != null && <span className="mr-2 text-[10px] font-medium text-muted-foreground">{delta > 0 ? "↑" : delta < 0 ? "↓" : "→"} {Math.abs(delta)}%</span>}
          {value == null ? "—" : isRoas ? value.toFixed(2) + "×" : euros.format(value)}</td>;
      })}
    </tr>;
  }
  return <DashboardCard title={title} contentClassName="pt-0">
    {!groups.length ? <p role="status" className="py-4 text-sm text-muted-foreground">{report.tablesAvailable ? "No campaign spend in this market during the last 21 days." : "Meta spend could not be loaded."}</p> :
      <div ref={region} className="min-w-0 overflow-x-auto scrollbar-none rounded-xl border border-foreground/[0.06]" role="region" aria-label={title} tabIndex={0}>
        <table className="w-full border-separate border-spacing-0 text-xs"><thead><tr className="bg-analytics-subtle">
          <th scope="col" className={`${sticky} z-20 border-t-0 bg-analytics-subtle font-medium`}>Country / campaign</th>
          {columns.map(c => <th scope="col" key={c.from} data-day={c.from}
            className={cn(cell, weekly ? "min-w-32" : "min-w-24", "border-t-0 py-3 font-medium text-muted-foreground", c.pending && "analytics-hatched")}>
            {label(c.from)}{weekly && " – " + label(c.to)}{weekly && (c.pending || overlapsGap(c)) && <span className="block text-[10px]">{c.pending ? "Unfinished" : "Attribution gap"}</span>}
          </th>)}
        </tr></thead><tbody>
          {row("Total spend", total, "spend")}{row("Total proceeds", total, "proceeds")}{row("Total blended ROAS", total, "roas")}
          {groups.map(g => <Fragment key={g.code}>
            {row(`${countryFlag(g.code)} ${marketCountryLabel(g.code)} · Blended ROAS`, g.values, "roas", { id: g.code })}
            {expanded.has(g.code) && <>{row("Total spend", g.values, "spend", { level: 1 })}{row("Total proceeds", g.values, "proceeds", { level: 1 })}{row("Organic proceeds", g.values, "organic", { level: 1 })}</>}
            {g.campaigns.map(c => <Fragment key={c.id}>
              {row(c.label.replace(/^[A-Z]{2}(?= - )/, countryFlag(g.code)), c.values, "roas", { id: c.id, level: 1, platform: c.platform, campaign: true })}
              {expanded.has(c.id) && <>{row("Spend", c.values, "spend", { level: 2 })}{row("Attributed proceeds", c.values, "proceeds", { level: 2 })}</>}
            </Fragment>)}
          </Fragment>)}
        </tbody></table>
      </div>}
  </DashboardCard>;
}

function MatureWeeklyRoas({ data, country }: { data: NonNullable<Report["weeklyD8"]>; country: string }) {
  const rows = data.rows.filter(row => country === "all" || row.country === country);
  const campaigns = rows.filter(row => row.type === "campaign");
  const ordered = campaigns.flatMap(campaign => [campaign, ...rows.filter(row => row.parentId === campaign.id)]);
  const title = "Mature weekly Meta ROAS";
  return <DashboardCard title={title} contentClassName="pt-0">
    <p className="mb-3 text-xs text-muted-foreground">
      Monday–Sunday install cohorts in Paris. Each install has eight days of follow-up for seven-day trials to bill. ROAS uses attributable net proceeds and Meta spend.
    </p>
    {!ordered.length || !data.weeks.length ? <p role="status" className="py-2 text-sm text-muted-foreground">No mature campaign data for this market.</p> :
      <div className="overflow-x-auto rounded-xl border border-foreground/[0.06]" role="region" aria-label={title} tabIndex={0}>
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead><tr className="bg-analytics-subtle">
            <th scope="col" className="min-w-52 px-3 py-3 text-left font-medium">Campaign / ad set</th>
            {data.weeks.map(week => <th scope="col" key={week.from} className={cn(cell, "min-w-32 border-t-0 font-medium text-muted-foreground")}>
              {label(week.from)} – {label(week.through)}
              {week.attributionGap && <span className="block text-[10px]">Attribution gap</span>}
            </th>)}
          </tr></thead>
          <tbody>{ordered.map(row => {
            const maturity = row.firstFullWeekMaturesAt;
            const pending = maturity && maturity > data.asOf;
            return <tr key={row.id}>
              <th scope="row" title={row.id} className={cn("border-t border-foreground/[0.06] px-3 py-2 text-left font-medium", row.type === "ad_set" && "pl-6 font-normal")}>
                {row.label}
                {pending && <time className="block text-[10px] text-muted-foreground" dateTime={maturity}>First week matures {reviewTime.format(Date.parse(maturity))} Lisbon</time>}
              </th>
              {row.weeks.map((value, i) => <td key={data.weeks[i].from} className={cell}>
                {value.roas == null ? "—" : value.roas.toFixed(2) + "×"}
                {value.spendEur != null && value.spendEur > 0 && <span className="block text-[10px] text-muted-foreground">{
                  value.proceedsEur == null ? "Proceeds unavailable" : euros.format(value.proceedsEur) + " proceeds"
                } / {euros.format(value.spendEur)} spend</span>}
              </td>)}
            </tr>;
          })}</tbody>
        </table>
      </div>}
  </DashboardCard>;
}

export function VersyMetaRoasTables({ report, country = "all" }: { report: Report; country?: string }) {
  return <div className="min-w-0 space-y-4">
    {report.metaUpdatedAt && <p className="text-right text-xs text-muted-foreground">
      {report.metaStale ? "Meta spend refresh delayed. Last verified " : "Meta spend updated "}
      <time dateTime={report.metaUpdatedAt}>{metaTime.format(new Date(report.metaUpdatedAt))} Paris</time>
    </p>}
    {report.weeklyD8 && <MatureWeeklyRoas data={report.weeklyD8} country={country} />}
    <VersyBlendedRoasChart trend={report.trend[country] ?? []} />
    <Matrix report={report} country={country} weekly={false} /><Matrix report={report} country={country} weekly />
  </div>;
}
