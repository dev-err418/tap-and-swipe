"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parisDay, periods, report, type Period, type Platform, type Snapshot } from "@/lib/meta-ads/report";
import { DashboardHeading } from "../DashboardHeading";
import { Blended, Breakdown, Calendar } from "./Performance";
import { MetricGuide } from "./MetricGuide";
import { AdsSkeleton } from "./AdsSkeleton";

const platforms = { both: "iOS & Android", ios: "iOS", android: "Android" };
const stamp = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function Picker<T extends string>({
  label,
  value,
  options,
  choose,
  help,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  choose: (v: T) => void;
  help?: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => choose(v as T)}>
      <SelectTrigger
        aria-label={label}
        title={help}
        size="sm"
        className="rounded-lg border-border bg-card text-[13px] text-card-foreground shadow-none"
      >
        <SelectValue>{options[value]}</SelectValue>
      </SelectTrigger>
      <SelectContent align="start" className="pp-frame bg-card">
        {(Object.keys(options) as T[]).map((k) => (
          <SelectItem key={k} value={k} className="pp-choice h-9 text-[13px]">
            {options[k]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function AdsReport({
  snapshot,
  period,
  platform,
}: {
  snapshot: Snapshot;
  period: Period;
  platform: Platform;
}) {
  const blended = useMemo(() => report(snapshot, "mature", platform), [snapshot, platform]);
  const calendar = useMemo(() => report(snapshot, "fourWeeks", platform), [snapshot, platform]);
  const details =
    period === "mature" ? blended : period === "fourWeeks" ? calendar : report(snapshot, period, platform);
  return (
    <>
      <Blended data={blended} showPeriod={period !== "mature"} />
      {(blended.total.dau == null || (blended.total.paid > 0 && blended.total.paidRetentionD7 == null)) && (
        <p className="ads-note">Session data is incomplete. Affected metrics are hidden.</p>
      )}
      <Breakdown data={details} settled={period === "mature"} />
      {!!calendar.markets.length && <Calendar data={calendar} />}
      {!!details.markets.length && <Breakdown data={details} settled={period === "mature"} daily />}
    </>
  );
}

export function MetaAds() {
  const [period, setPeriod] = useState<Period>("mature");
  const [os, setOs] = useState<keyof typeof platforms>("both");
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [busy, setBusy] = useState(true);
  const [warning, setWarning] = useState(false);
  const lastAttempt = useRef(0);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async (force: boolean) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    lastAttempt.current = Date.now();
    setBusy(true);
    try {
      const response = await fetch("/api/analytics/meta-ads" + (force ? "?refresh=1" : ""), {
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
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => refresh(false), 0);
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "r") {
        e.preventDefault();
        void refresh(true);
      }
    };
    window.addEventListener("keydown", key);
    return () => {
      clearTimeout(initial);
      pending.current?.abort();
      pending.current = null;
      window.removeEventListener("keydown", key);
    };
  }, [refresh]);

  useEffect(() => {
    const tick = () => {
      const now = Date.now();
      const last = warning ? lastAttempt.current : (snapshot?.time ?? lastAttempt.current);
      if (document.visibilityState === "visible" && (now - last >= 600000 || parisDay(now) !== parisDay(last)))
        void refresh(true);
    };
    const timer = setInterval(tick, 60000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [snapshot, refresh, warning]);

  const updated = snapshot ? "Updated " + stamp.format(snapshot.time) + " Paris" : "";
  return (
    <>
      <DashboardHeading tool="meta-ads" />
      <div className="ads-controls">
        <Picker label="Platform" value={os} options={platforms} choose={setOs} />
        <Picker
          label="Table period"
          value={period}
          options={periods}
          choose={setPeriod}
          help="Changes the tables. Daily ROAS always shows four weeks and Blended performance uses seven settled days."
        />
        <span className="ads-stamp" aria-live="polite">
          {busy ? "Updating…" : updated}
        </span>
        <Button
          size="icon-sm"
          variant="outline"
          aria-label="Refresh"
          disabled={busy}
          title={"Refresh (⌘R) · " + updated}
          className="shadow-none"
          onClick={() => refresh(true)}
        >
          <RefreshCw className={busy ? "motion-safe:animate-spin" : ""} />
        </Button>
        <MetricGuide />
      </div>
      {warning && (
        <p role="alert" className="ads-note">
          {snapshot ? "Couldn’t refresh. Showing saved results." : "Couldn’t load ads. Press Refresh to retry."}
        </p>
      )}
      {snapshot ? (
        <AdsReport snapshot={snapshot} period={period} platform={os === "both" ? "" : os} />
      ) : (
        busy && <AdsSkeleton />
      )}
    </>
  );
}
