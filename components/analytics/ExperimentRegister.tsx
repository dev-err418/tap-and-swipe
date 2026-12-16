"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { LabRun } from "@/lib/versy-lab";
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
const goalLabels = { APPU:"D8 net APPU", Retention:"D1 return", "Widget opt-in":"D7 installs" };
function Results({run, report}: { run: LabRun; report?: LabReport }) {
  const stats = report?.progress?.[run.id];
  const plan = run.plan;
  if (!run.launched) return <p>Enrollment has not started.</p>;
  if (!report) return <div role="status" aria-label="Loading experiment data" className="grid gap-3 motion-safe:animate-pulse">
    {[1,2,3].map(i => <i key={i} className="pp-placeholder h-5 max-w-2xl"/>)}</div>;
  if (!plan || !stats) return <p>Sample data unavailable.</p>;
  const money = run.goal === "APPU";
  const early = money && (run.report === "journey" || !run.report);
  return <>
    <div className="pp-evidence">
      <b>Sample · {count(stats.credited)} / {count(stats.required!)}</b>
      <span>{count(stats.remaining!)} still needed across variants</span>
      <b>Significance</b>
      {report.stale || stats.hold ? <span className="pp-hold">{report.stale ? "Stale snapshot · refresh before review." : stats.hold}</span>
        : stats.comparisons.map(c => <span key={c.variant}>
          {plan.retrospective && "Exploratory · "}{c.variant.replaceAll("_"," ")} vs {plan.control.replaceAll("_"," ")} · {
            money ? amount(c.difference) : (100*c.difference).toFixed(2)+" pp"} · adjusted p {c.adjustedP < .001 ? "< 0.001" : "= "+c.adjustedP.toFixed(3)}
          {c.adjustedP < .05 ? " · significant" : " · inconclusive"}
        </span>)}
    </div>
    <div className="pp-table"><table>
      <thead><tr><th>Variant</th><th>Split</th><th>Exposed</th>
        {early && <><th>24h eligible</th><th>Direct</th><th>Trials</th></>}
        <th>Eligible / target</th><th>{money ? "Paid" : "Converted"}</th><th>{goalLabels[run.goal]}</th></tr></thead>
      <tbody>{Object.entries(run.variants).map(([id, weight]) => {
        const row = report.rows.find(r => r.experiment === run.id && r.variant === id);
        return <tr key={id}><td>{id.replaceAll("_", " ")}{id === plan.control && " · control"}</td>
          <td>{+weight.toFixed(2)}%</td><td>{row ? count(row.users) : "—"}</td>
          {early && <><td>{row?.early?.users ?? "—"}</td><td>{row?.early?.direct ?? "—"}</td><td>{row?.early?.trials ?? "—"}</td></>}
          <td>{row ? count(row.eligible) : "—"} / {count(stats.targets[id])}</td><td>{row?.successes ?? "—"}</td>
          <td>{!row?.eligible ? "—" : money ? row.proceeds == null ? "—" : amount(row.proceeds/row.eligible)
            : (100*row.successes/row.eligible).toFixed(2)+"%"}</td></tr>;
      })}</tbody>
    </table></div>
    <p>{money ? "Eight full days from assignment, including non-payers. Direct charges and paid trial conversions count, less refunds. Free trial starts add no revenue."
      : run.goal === "Retention" ? "At least one session 24–48 hours after exposure, among users with 48 hours of follow-up."
      : "First widget detected within seven days among users with seven full days of follow-up."}
      {run.report === "paywalls" && " Includes 50/50 assignments only."}</p>
    <p>{plan.retrospective ? "Retrospective estimate" : "Fixed plan"} · {plan.source} · baseline {money ? amount(plan.baseline) : (100*plan.baseline).toFixed(2)+"%"} · {+(100*plan.relativeMde).toFixed(3)}% relative lift · 95% confidence · 80% power · {money ? "Welch’s t-test" : "Two-proportion z-test"}{Object.keys(run.variants).length > 2 && " · Bonferroni correction"}</p>
    <p>Superwall · {new Date(report.asOf).toLocaleString("en-GB",{timeZone:"Europe/Paris"})} Paris</p>
  </>;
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
      const readiness = sample ? {...sample, observed: sample.credited} : {
        ...pending, reason: !run.launched ? "Enrollment has not started." : report ? "Sample data unavailable." : "Loading Superwall…",
      };
      return <details key={run.platform + run.id}>
        <summary><ChevronRight size={14}/><b className="flex items-center gap-2">
          {!report && run.launched ? <span role="status" aria-label="Loading sample" className="pp-loading motion-safe:animate-spin"/> :
            <ReadinessIndicator sampleOnly waitingForWeek={sample?.waitingForWeek && !run.analyzed} readiness={readiness}/>}{run.title}
        </b><span>{run.platform === "ios" ? "iOS" : "Android"}</span>
          <span>{run.goal}</span><span>{current}</span><span title={run.launched}>{launchAge(run.launched, today)}</span></summary>
        <div className="pp-detail">
          <p>{run.hypothesis}</p><p>Exposure · {run.exposure}</p>
          <p>{run.id} · {[["Design", run.designed], ["Ready", run.ready], ["Development started", run.developmentStarted], ["Launch", run.launched], ["Review", run.review], ["Analyzed", run.analyzed]]
            .filter(([,date]) => date).map(([label,date]) => label + " " + date).join(" · ")}</p>
          {run.decision && <b>{run.decision}</b>}
          <Results run={run} report={report}/>
          <div className="flex flex-wrap gap-4">
            <a href={`https://superwall.com/applications/${run.platform === "ios" ? 51393 : 58115}`} target="_blank" rel="noreferrer">Superwall ↗</a>
          </div>
        </div>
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
  const signals = pairs.filter(p => p.contrasts.some(c => c.adjustedP < .05));
  return <section className="pp-register pp-combos">
    <h3>{platform === "ios" ? "iOS" : "Android"} · Onboarding combinations</h3>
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
        <thead><tr><th>{name(pair.left)}</th><th>{name(pair.right)}</th><th>Shared</th><th>Direct · 24h</th><th>Trials · 24h</th><th>D1 return</th><th>D8 eligible</th><th>D8 APPU</th></tr></thead>
        <tbody>{[...pair.cells].sort((a,b)=>a.left.localeCompare(b.left)||a.right.localeCompare(b.right)).map(c=>
          <tr key={c.left+"/"+c.right}><td>{armLabel(c.left)}</td><td>{armLabel(c.right)}</td><td>{count(c.users)}</td>
            <td>{rate(c.direct,c.users)}</td><td>{rate(c.trials,c.users)}</td><td title={c.retained+" / "+c.d1}>{rate(c.retained,c.d1)}</td>
            <td>{count(c.mature)}</td><td>{!c.mature || c.net == null ? "—" : amount(c.net/c.mature)}</td></tr>)}</tbody>
      </table></div>
      <div>{!pair.contrasts.length ? "D8 interaction pending · Each comparison needs four groups with at least 50 mature users and 10 payers each."
        : pair.contrasts.map(c=><div key={c.left+"/"+c.right}>{armLabel(c.left)} × {armLabel(c.right)} · D8 interaction {amount(c.difference)} · adjusted p = {c.adjustedP.toPrecision(3)}</div>)}</div>
      {!!signals.length && !report.stale && <div>Exploratory signals · {signals.map(p=>name(p.left)+" × "+name(p.right)).join(" · ")}</div>}
      <div>Exploratory only. Earlier screens can change who reaches a later test. Confirm promising combinations in a randomized follow-up.</div>
    </>}
  </section>;
}

export function Combinations({runs,scope,goal}: {runs:LabRun[];scope:string;goal:string}) {
  return <>{(["ios","android"] as const).map(platform=>
    (scope === "Everyone" || scope.toLowerCase() === platform) &&
      <PlatformCombinations key={platform} platform={platform} runs={runs} goal={goal}/>)}</>;
}
