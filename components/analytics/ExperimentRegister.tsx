"use client";

import { useEffect, useState, type ReactNode } from "react";
import { preload } from "react-dom";
import { SiApple, SiAndroid } from "@icons-pack/react-simple-icons";
import { Card } from "@/components/ui/card";
import { ArrowRight } from "lucide-react";
import type { LabRun } from "@/lib/versy-lab";
import { ExperimentTable, variantName } from "./ExperimentTable";
import type { LabReport } from "@/lib/versy-lab-report";
import { calculateExperimentReadiness } from "@/lib/experiment-stats";
import { ReadinessIndicator } from "./ExperimentStats";
import { compareRuns, launchAge, phase } from "@/lib/product-pulse";
import type { LabSource as Source, LabSnapshots } from "@/lib/versy-lab-snapshots";

const pending = calculateExperimentReadiness([], "conversion_rate");
function source(run: LabRun): Source {
  return run.report === "journey" ? "journey" : run.report ? "proceeds" : "release";
}

function useReport(platform: LabRun["platform"], kind: Source, enabled: boolean, initial?: LabReport) {
  const endpoint = `/api/analytics/versy-lab?platform=${platform}&source=${kind}`;
  if (enabled && !initial) preload(endpoint, { as: "fetch", crossOrigin: "anonymous" });
  const [report, setReport] = useState(initial);
  const [refreshing, setRefreshing] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw Error();
        const value = await response.json();
        if (value.status !== "ready") throw Error();
        if (!controller.signal.aborted) setReport(value);
      } catch {
        if (!controller.signal.aborted) setReport(previous => previous
          ? { ...previous, stale: true }
          : {status: "unavailable", asOf: "", rows: []});
      } finally {
        if (!controller.signal.aborted) setRefreshing(false);
      }
    });
    return () => controller.abort();
  }, [endpoint, enabled]);
  return { report, refreshing: enabled && refreshing };
}

function usePlatformReports(platform: LabRun["platform"], runs: LabRun[], initial: LabSnapshots) {
  const has = (kind: Source) => runs.some(run => run.platform === platform && source(run) === kind);
  return {
    release: useReport(platform, "release", has("release"), initial[`${platform}-release`]),
    journey: useReport(platform, "journey", has("journey"), initial[`${platform}-journey`]),
    proceeds: useReport(platform, "proceeds", has("proceeds"), initial[`${platform}-proceeds`]),
  };
}

const count = (n: number) => n.toLocaleString("en-US");
const amount = (n: number) => n.toLocaleString("en-US", {style:"currency",currency:"USD",minimumFractionDigits:3});
function PlatformLabel({platform}: {platform:LabRun["platform"]}) {
  const Icon = platform === "ios" ? SiApple : SiAndroid;
  return <span className="pp-platform"><Icon size={12} aria-hidden="true"/>{platform === "ios" ? "iOS" : "Android"}</span>;
}

export function ExperimentDetails({run, report}: { run: LabRun; report?: LabReport }) {
  const stats = report?.progress?.[run.id];
  const plan = run.plan;
  const money = run.goal === "APPU";
  const retention = run.goal === "Retention";
  return <div className="pp-detail">
    {!run.launched ? <p>Enrollment has not started.</p>
      : !plan ? <p>Sample data unavailable.</p>
      : !report ? <ExperimentTable run={run} loading rows={[]} targets={{}} previews={{}}/>
      : !stats ? <p>Sample data unavailable.</p>
      : <ExperimentTable run={run} rows={report.rows} targets={stats.targets} previews={report.stale ? {} : stats.previews ?? {}}/>}
    <footer className="pp-notes">
      <p className="pp-hypothesis">{run.hypothesis}</p>
      {run.decision && <b>{run.decision}</b>}
      {run.launched && report && plan && stats && <>
        <div className="pp-evidence">
          <b>Sample · {count(stats.credited)} / {count(stats.required!)}</b>
          {stats.remaining != null && stats.remaining > 0 && <span>{count(stats.remaining)} still needed across variants</span>}
          {!report.stale && stats.estimatedDaysRemaining != null && stats.estimatedDaysRemaining > 0 &&
            <span>~{count(stats.estimatedDaysRemaining)}d left · around {new Date(stats.estimatedCompletionAt!).toLocaleDateString("en-GB",
              {day:"numeric",month:"short",year:"numeric",timeZone:"Europe/Paris"})}</span>}
        </div>
        <div className="pp-evidence">
          <b>{retention ? "Active days · significance" : "Significance"}</b>
          {report.stale || stats.hold ? <span className="pp-hold">{report.stale ? "Stale snapshot · refresh before review." : stats.hold}</span>
            : stats.comparisons.map(c => <span key={c.variant}>
              {plan.retrospective && "Exploratory · "}{variantName(run,c.variant)} vs {variantName(run,plan.control)} · {
                money ? amount(c.difference) : retention ? c.difference.toFixed(2)+" days" : (100*c.difference).toFixed(2)+" pp"} · adjusted p {c.adjustedP < .001 ? "< 0.001" : "= "+c.adjustedP.toFixed(3)}
              {c.significant ? " · significant" : " · inconclusive"}
            </span>)}
        </div>
      </>}
    </footer>
  </div>;
}

function ExperimentRow({children, run, report}: {children: ReactNode; run: LabRun; report?: LabReport}) {
  const [open, setOpen] = useState(false);
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{children}</summary>
    {open && <ExperimentDetails run={run} report={report}/>}
  </details>;
}

export function ExperimentRegister({runs, today, toolbar, initialReports = {}}: {
  runs: LabRun[]; today: string; toolbar?: ReactNode; initialReports?: LabSnapshots;
}) {
  const reports = { ios: usePlatformReports("ios", runs, initialReports), android: usePlatformReports("android", runs, initialReports) };
  const visible = [...runs].sort(compareRuns);
  const sources = [...Object.values(reports.ios), ...Object.values(reports.android)];
  const refreshing = sources.some(s => s.refreshing);
  const stale = sources.some(s => s.report?.stale);
  return <Card className="pp-frame pp-register gap-0 py-0">
    {toolbar}
    {refreshing && <span className="sr-only" role="status" aria-busy="true">Refreshing experiment results</span>}
    {!refreshing && stale && <p role="alert">Some experiments couldn’t refresh. Showing saved results.</p>}
    <div className="pp-list">
      {visible.length === 0 && <p>No experiments match these filters.</p>}
      {visible.map(run => {
        const current = phase(run, today);
        const { report } = reports[run.platform][source(run)];
        const sample = run.launched ? report?.progress?.[run.id] : undefined;
        const days = report?.stale ? null : sample?.estimatedDaysRemaining;
        const readiness = sample ? {...sample, observed: sample.credited} : {
          ...pending, reason: !run.launched ? "Enrollment has not started." : report ? "Sample data unavailable." : "Loading Superwall…",
        };
        return <ExperimentRow key={run.platform + run.id} run={run} report={report}>
          <ArrowRight size={16} aria-hidden/><b className="flex items-center gap-2">
            {!report && run.launched ? <span role="status" aria-label="Loading sample" className="pp-loading motion-safe:animate-spin"/> :
              <ReadinessIndicator sampleOnly waitingForWeek={sample?.waitingForWeek && !run.analyzed} readiness={readiness}/>}{run.title}
          </b><PlatformLabel platform={run.platform}/>
            <span className="pp-goal">{run.goal}</span><span className="pp-phase">{current}</span>
            <span className="pp-eta">{run.launched && !run.analyzed && (!report
              ? <span className="block h-3 w-14 rounded-md bg-accent motion-safe:animate-pulse"/>
              : days == null ? "ETA pending" : days === 0 ? "Target met" : `~${count(days)}d left`)}</span>
            <span title={run.launched}>{launchAge(run.launched, today)}</span>
        </ExperimentRow>;
      })}
    </div>
  </Card>;
}
