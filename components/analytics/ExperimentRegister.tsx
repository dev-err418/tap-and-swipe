"use client";

import { useEffect, useState } from "react";
import { SiApple, SiAndroid } from "@icons-pack/react-simple-icons";
import { ChevronRight } from "lucide-react";
import type { LabRun } from "@/lib/versy-lab";
import { bestValues, ExperimentTable, ratio, variantName } from "./ExperimentTable";
import type { LabReport } from "@/lib/versy-lab-report";
import { calculateExperimentReadiness } from "@/lib/experiment-stats";
import { ReadinessIndicator } from "./ExperimentStats";
import { compareRuns, launchAge, phase } from "@/lib/product-pulse";

type Source = "combinations" | "release" | "journey" | "proceeds";
const pending = calculateExperimentReadiness([], "conversion_rate");
function source(run: LabRun): Exclude<Source, "combinations"> {
  return run.report === "journey" ? "journey" : run.report ? "proceeds" : "release";
}

function useReport(platform: LabRun["platform"], kind: Source, enabled: boolean) {
  const [report, setReport] = useState<LabReport>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch(`/api/analytics/versy-lab?platform=${platform}&source=${kind}`, { signal: controller.signal, cache: "no-store" })
      .then(async r => {
        if (!r.ok) throw Error();
        const value = await r.json();
        if (!controller.signal.aborted) setReport(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setReport({status: "unavailable", asOf: "", rows: []});
      });
    return () => controller.abort();
  }, [platform, kind, enabled]);
  return report;
}

function usePlatformReports(platform: LabRun["platform"], runs: LabRun[]) {
  const has = (kind: Source) => runs.some(run => run.platform === platform && source(run) === kind);
  return {
    release: useReport(platform, "release", has("release")),
    journey: useReport(platform, "journey", has("journey")),
    proceeds: useReport(platform, "proceeds", has("proceeds")),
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
      : !report ? <div role="status" aria-label="Loading experiment data" className="grid gap-3 motion-safe:animate-pulse">
        {[1,2,3].map(i => <i key={i} className="pp-placeholder h-5 max-w-2xl"/>)}</div>
      : !plan || !stats ? <p>Sample data unavailable.</p>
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

export function ExperimentRegister({runs, today}: {runs: LabRun[]; today: string}) {
  const reports = { ios: usePlatformReports("ios", runs), android: usePlatformReports("android", runs) };
  const visible = [...runs].sort(compareRuns);
  return <div className="pp-register">
    {visible.length === 0 && <p>No experiments match these filters.</p>}
    {visible.map(run => {
      const current = phase(run, today);
      const report = reports[run.platform][source(run)];
      const sample = run.launched ? report?.progress?.[run.id] : undefined;
      const days = sample?.estimatedDaysRemaining;
      const readiness = sample ? {...sample, observed: sample.credited} : {
        ...pending, reason: !run.launched ? "Enrollment has not started." : report ? "Sample data unavailable." : "Loading Superwall…",
      };
      return <details key={run.platform + run.id}>
        <summary><ChevronRight size={14}/><b className="flex items-center gap-2">
          {!report && run.launched ? <span role="status" aria-label="Loading sample" className="pp-loading motion-safe:animate-spin"/> :
            <ReadinessIndicator sampleOnly waitingForWeek={sample?.waitingForWeek && !run.analyzed} readiness={readiness}/>}{run.title}
        </b><PlatformLabel platform={run.platform}/>
          <span className="pp-goal">{run.goal}</span><span className="pp-phase">{current}</span>
          <span className="pp-eta">{run.launched && !run.analyzed && (!report
            ? <i className="pp-placeholder ml-auto h-3 w-14 motion-safe:animate-pulse"/>
            : days == null ? "ETA pending" : days === 0 ? "Target met" : `~${count(days)}d left`)}</span>
          <span title={run.launched}>{launchAge(run.launched, today)}</span></summary>
        <ExperimentDetails run={run} report={report}/>
      </details>;
    })}
  </div>;
}

const armLabel = (key: string) => {
  const labels: Record<string,string> = { bible_widget:"Full", bible_widget_shorter:"Shorter", verso:"Verso" };
  return labels[key] ?? key.replaceAll("_"," ");
};

function PlatformCombinations({platform,runs,goal}: {platform:LabRun["platform"]; runs:LabRun[]; goal:string}) {
  const report = useReport(platform,"combinations",true);
  const [selected,setSelected] = useState("");
  const platformRuns = runs.filter(r=>r.platform === platform);
  const name = (id:string) => platformRuns.find(r=>r.id===id)?.title ?? id;
  const pairs = report?.pairs?.filter(pair => goal === "All goals" ||
    platformRuns.some(r => r.goal === goal && (r.id === pair.left || r.id === pair.right))) ?? [];
  const id = (pair: {left:string;right:string}) => pair.left + "/" + pair.right;
  const pair = pairs.find(p => id(p) === selected) ?? pairs[0];
  const rate = (n:number,d:number) => d ? (100*n/d).toFixed(1)+"%" : "—";
  const cells = pair?.cells ?? [];
  const top = {
    trials: bestValues(cells, c => ratio(c.trials,c.earlyUsers)),
    direct: bestValues(cells, c => ratio(c.direct,c.earlyUsers)),
    paid: bestValues(cells, c => ratio(c.paid,c.mature)),
    refund: bestValues(cells, c => ratio(c.refunded,c.paidToDate), true),
    d1: bestValues(cells, c => ratio(c.retained,c.d1)),
    appu: bestValues(cells, c => ratio(c.net ?? undefined,c.mature)),
  };
  const signals = pairs.filter(p => p.signal);
  return <section className="pp-register pp-combos">
    <h3><PlatformLabel platform={platform}/> · Onboarding combinations</h3>
    {!report ? <div role="status" aria-label="Loading combinations" className="grid gap-3 motion-safe:animate-pulse">
      {[1,2,3,4].map(i=><i key={i} className="pp-placeholder h-6"/>)}</div>
    : report.status !== "ready" ? <div>Overlap data unavailable.</div>
    : !pair ? <div>No shared assignments for this goal yet.</div> : <>
      <div className="pp-controls">
        <select className="pp-picker" aria-label={platform+" experiment pair"} value={id(pair)} onChange={e=>setSelected(e.target.value)}>
          {pairs.map(p=><option key={id(p)} value={id(p)}>{name(p.left)} × {name(p.right)} · {count(p.users)}</option>)}
        </select>
        <span>{pairs.length} overlapping pairs · {count(pair.users)} shared users</span>
      </div>
      <div>{report.stale && <b>Stale snapshot · </b>}Both assignments recorded within 24 hours of Welcome, including annual prices set up to one minute before Welcome. Outcomes start at Welcome. People can appear in several pairs.</div>
      <div className="pp-table"><table>
        <thead><tr><th>{name(pair.left)}</th><th>{name(pair.right)}</th><th>Shared</th><th>Trial start</th><th>Initial conversion</th><th>Paid rate</th><th>Refund rate</th><th>D1 return</th><th>D8 eligible</th><th>D8 APPU</th></tr></thead>
        <tbody>{[...pair.cells].sort((a,b)=>a.left.localeCompare(b.left)||a.right.localeCompare(b.right)).map(c=>
          <tr key={c.left+"/"+c.right}><td>{armLabel(c.left)}</td><td>{armLabel(c.right)}</td><td>{count(c.users)}</td>
            <td className={top.trials(c)}>{rate(c.trials,c.earlyUsers)}</td><td className={top.direct(c)}>{rate(c.direct,c.earlyUsers)}</td><td className={top.paid(c)}>{rate(c.paid,c.mature)}</td><td className={top.refund(c)}>{rate(c.refunded,c.paidToDate)}</td><td className={top.d1(c)} title={c.retained+" / "+c.d1}>{rate(c.retained,c.d1)}</td>
            <td>{count(c.mature)}</td><td className={top.appu(c)}>{!c.mature || c.net == null ? "—" : amount(c.net/c.mature)}</td></tr>)}</tbody>
      </table></div>
      <div>{!pair.contrasts.length ? "D8 interaction pending · Each comparison needs four groups with at least 50 mature users and 10 payers each."
        : pair.contrasts.map(c=><div key={c.left+"/"+c.right}>{armLabel(c.left)} × {armLabel(c.right)} · D8 interaction {amount(c.difference)} · adjusted p = {c.adjustedP.toPrecision(3)}</div>)}</div>
      {!!signals.length && !report.stale && <div>Exploratory signals · {signals.map(p=>name(p.left)+" × "+name(p.right)).join(" · ")}</div>}
      <div>Exploratory only · {pair.confidenceLevel * 100}% confidence for this pair. Earlier screens can change who reaches a later test. Confirm promising combinations in a randomized follow-up.</div>
    </>}
  </section>;
}

export function Combinations({runs,scope,goal}: {runs:LabRun[];scope:string;goal:string}) {
  return <>{(["ios","android"] as const).map(platform=>
    (scope === "Everyone" || scope.toLowerCase() === platform) &&
      <PlatformCombinations key={platform} platform={platform} runs={runs} goal={goal}/>)}</>;
}
