"use client";

import { useEffect, useMemo, useState } from "react";
import { preload } from "react-dom";
import { CalendarDays } from "lucide-react";
import { parisDay, periods, report, type Period, type Platform, type Snapshot } from "@/lib/meta-ads/report";
import { DashboardHeading } from "../DashboardHeading";
import { Group, Picker } from "../DashboardFilters";
import { Blended, Breakdown, Calendar } from "./Performance";
import { AdsSkeleton } from "./AdsSkeleton";

const endpoint = "/api/analytics/meta-ads?refresh=1";
const platforms = { "iOS & Android": "", iOS: "ios", Android: "android" } as const;
const periodNames = Object.values(periods);

export function AdsReport({
  snapshot,
  period,
  platform,
  controls,
}: {
  snapshot: Snapshot;
  period: Period;
  platform: Platform;
  controls?: React.ReactNode;
}) {
  const blended = useMemo(() => report(snapshot, "mature", platform), [snapshot, platform]);
  const calendar = useMemo(() => report(snapshot, "fourWeeks", platform), [snapshot, platform]);
  const details =
    period === "mature" ? blended : period === "fourWeeks" ? calendar : report(snapshot, period, platform);
  return (
    <>
      <section className="pp-frame pp-overview" aria-label="Blended performance">
        <div className="pp-controls">
          {controls}
          <span
            className="pp-meta"
            title="Blended performance · Seven settled Paris install dates vs the previous seven. Includes organic and unattributed installs and excludes known Apple Ads."
          >
            <CalendarDays size={14} aria-hidden />
            {period !== "mature" && "Settled · "}
            {blended.range} vs {blended.previousRange} · Paris
          </span>
        </div>
        <Blended data={blended} />
      </section>
      {(blended.total.dau == null || (blended.total.paid > 0 && blended.total.paidRetentionD7 == null)) && (
        <p className="ads-note">Session data is incomplete. Affected metrics are hidden.</p>
      )}
      <Breakdown data={details} settled={period === "mature"} />
      {!!calendar.markets.length && <Calendar data={calendar} />}
      {!!details.markets.length && <Breakdown data={details} settled={period === "mature"} daily />}
    </>
  );
}

export function MetaAds({ initial }: { initial?: Snapshot } = {}) {
  // A preload delays the window load event. With a saved report, let the
  // effect revalidate in the background without holding up the page.
  if (!initial) preload(endpoint, { as: "fetch", crossOrigin: "anonymous" });
  const [period, setPeriod] = useState<Period>("mature");
  const [os, setOs] = useState<keyof typeof platforms>("iOS & Android");
  const [snapshot, setSnapshot] = useState(initial);
  const [refreshing, setRefreshing] = useState(true);
  const [warning, setWarning] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    let pending = false,
      lastAttempt = 0;
    async function refresh() {
      if (pending) return;
      pending = true;
      setRefreshing(true);
      lastAttempt = Date.now();
      try {
        const response = await fetch(endpoint, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          window.location.replace("/login?tool=meta-ads");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!controller.signal.aborted) {
          setSnapshot(data.snapshot);
          setWarning(data.stale);
        }
      } catch {
        if (!controller.signal.aborted) setWarning(true);
      } finally {
        pending = false;
        if (!controller.signal.aborted) setRefreshing(false);
      }
    }
    const tick = () => {
      const now = Date.now();
      if (
        document.visibilityState === "visible" &&
        (now - lastAttempt >= 600000 || parisDay(now) !== parisDay(lastAttempt))
      )
        void refresh();
    };
    queueMicrotask(() => {
      if (!controller.signal.aborted) void refresh();
    });
    const timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const controls = (
    <>
      <Group
        label="Platform"
        items={Object.keys(platforms)}
        value={os}
        choose={(v) => setOs(v as keyof typeof platforms)}
      />
      <Picker
        label="Table period"
        items={periodNames}
        value={periods[period]}
        choose={(v) => setPeriod((Object.keys(periods) as Period[]).find((k) => periods[k] === v) ?? "mature")}
      />
      {snapshot && refreshing && (
        <span role="status" aria-busy="true" aria-label="Refreshing saved results" className="pp-loading motion-safe:animate-spin" />
      )}
    </>
  );
  return (
    <>
      <DashboardHeading tool="meta-ads" />
      {warning && (
        <p role="alert" className="ads-note">
          {snapshot ? "Couldn’t refresh. Showing saved results." : "Couldn’t load ads. Reload the page to retry."}
        </p>
      )}
      {snapshot ? (
        <AdsReport snapshot={snapshot} period={period} platform={platforms[os]} controls={controls} />
      ) : (
        !warning && <AdsSkeleton controls={controls} />
      )}
    </>
  );
}
