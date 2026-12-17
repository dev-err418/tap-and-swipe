"use client";

import { useEffect, useMemo, useState } from "react";
import { preload } from "react-dom";
import { CalendarDays } from "lucide-react";
import { day, iso, monday, short, type Interval } from "@/lib/product-pulse";
import { entries, parisDate } from "@/lib/versy-content/activity";
import type { Studio } from "@/lib/versy-content/model";
import type { Installs, Reading } from "@/lib/versy-content/impact";
import { Group, Picker } from "./DashboardFilters";

const periods = ["This week", "Last 4 weeks", "All time"];
export const tints = ["var(--chart-1)", "var(--chart-2)", "#9168cb", "var(--chart-3)"];
export const date = (t: number, zone = "Europe/Paris") =>
  new Date(t).toLocaleString("en-GB", {
    timeZone: zone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
export const number = (n?: number) => (n === undefined ? "—" : n.toLocaleString("en-GB"));

async function request<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch("/api/content/" + path, { cache: "no-store", signal });
  if (!response.ok) throw Error("Studio unavailable");
  return response.json();
}

type Metrics = { history: Reading[]; report?: Installs };
const empty: Studio = { enabled: false, reels: [], sources: [], accounts: [] };
export function useStudio(
  today: string,
  includeScheduled = false,
  initialPeriod: (typeof periods)[number] = periods[0],
) {
  for (const path of ["list", "series", "installs"]) {
    preload("/api/content/" + path, { as: "fetch", crossOrigin: "anonymous" });
  }
  const [studio, setStudio] = useState<Studio>();
  const [metrics, setMetrics] = useState<Metrics>({ history: [] });
  const [error, setError] = useState(false);
  const [period, setPeriod] = useState(initialPeriod);
  const [unit, setUnit] = useState<Interval>("Day");
  const [scope, setScope] = useState("All languages");
  const [checked, setChecked] = useState(0);
  const [current, setCurrent] = useState(today);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh(initial = false) {
      try {
        if (!initial && document.visibilityState === "hidden") return;
        // These are independent reads. Handle optional failures immediately,
        // even if the primary list fails or finishes last.
        const list = request<Studio>("list", signal);
        const series = request<Reading[]>("series", signal).catch(() => undefined);
        const installs = request<Installs>("installs", signal).catch(() => undefined);
        const data = await list;
        if (signal.aborted) return;
        setStudio(data);
        setError(false);
        setChecked(Date.now());
        setCurrent(parisDate(Date.now()));
        if (data.reels.some((r) => r.published)) {
          const history = await series;
          if (!history) throw Error("Series unavailable");
          if (signal.aborted) return;
          if (initial) setMetrics({ history });
          const report = history.length ? await installs : undefined;
          if (!signal.aborted && (report || !initial)) setMetrics({ history, report });
        }
      } catch {
        if (!signal.aborted) setError(true);
      } finally {
        if (!signal.aborted) timer = setTimeout(refresh, 60000);
      }
    }
    queueMicrotask(() => {
      if (!signal.aborted) void refresh(true);
    });
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);
  const data = studio ?? empty;
  const items = useMemo(() => entries(data), [data]);
  const end =
    includeScheduled && period === periods[0]
      ? iso(Date.parse(monday(current)) + 6 * day)
      : includeScheduled && period === periods[2] && items[0]?.date > current
        ? items[0].date
        : current;
  const earliest = items.at(-1)?.date ?? current;
  const start =
    period === periods[0]
      ? monday(end)
      : period === periods[1]
        ? iso(Date.parse(monday(end)) - 21 * day)
        : earliest < current
          ? earliest
          : current;
  return {
    studio,
    data,
    items,
    metrics,
    checked,
    error,
    start,
    end,
    period,
    setPeriod,
    scope,
    setScope,
    unit,
    setUnit,
  };
}

export function StudioControls({
  filters,
  children,
}: {
  filters: ReturnType<typeof useStudio>;
  children?: React.ReactNode;
}) {
  const { data, period, setPeriod, scope, setScope, unit, setUnit, start, end } = filters;
  const days = (Date.parse(end) - Date.parse(start)) / day + 1;
  return (
    <div className="pp-controls">
      <Group label="Period" items={periods} value={period} choose={setPeriod} />
      <Picker
        label="Language"
        items={["All languages", ...new Set(data.reels.map((r) => r.language.toUpperCase()))]}
        value={scope}
        choose={setScope}
      />
      {children}
      <Group label="Interval" items={["Day", "Week"]} value={unit} choose={(v) => setUnit(v as Interval)} />
      <span className="pp-meta">
        <CalendarDays size={14} aria-hidden />
        {short(start)} – {short(end)} · {days} {days === 1 ? "day" : "days"} · Paris
      </span>
    </div>
  );
}
