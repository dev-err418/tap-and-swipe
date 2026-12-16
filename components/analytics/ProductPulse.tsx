"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { day, iso, monday, short, series, milestones, phase, phases, type Interval, type Milestone } from "@/lib/product-pulse";
import type { LabRun } from "@/lib/versy-lab";
import { Combinations, ExperimentRegister } from "./ExperimentRegister";

const colors = ["#505050", "#666", "#7b7b7b", "#aaa", "#ccc"];
const tints = { ready: "#2c70c7", launched: "#df5037", analyzed: "#26a676" };
const periods = ["This week", "Last 4 weeks", "Since Lab started"];
const keys = Object.keys(milestones) as Milestone[];

function Group({items, value, choose, label}: {items: string[]; value: string; choose: (v: string) => void; label: string}) {
  return <div role="group" aria-label={label} className="pp-group">
    {items.map(item => <button key={item} aria-pressed={item === value} onClick={() => choose(item)}>{item}</button>)}
  </div>;
}
function Picker({items, value, choose, label}: {items: string[]; value: string; choose: (v: string) => void; label: string}) {
  return <label className="pp-picker"><span aria-hidden>{value}</span><ChevronDown size={12} />
    <select aria-label={label} value={value} onChange={event => choose(event.target.value)}>
      {items.map(item => <option key={item}>{item}</option>)}
    </select>
  </label>;
}

export default function ProductPulse({runs, today, initialScope}: {
  runs: LabRun[]; today: string; initialScope: string;
}) {
  const first = runs.flatMap(r => [r.designed, r.ready, r.launched].filter((d): d is string => !!d)).sort()[0] ?? today;
  const fourWeeks = iso(Date.parse(monday(today)) - 21 * day);
  const [period, setPeriod] = useState(periods[1]);
  const [scope, setScope] = useState(initialScope);
  const [goal, setGoal] = useState("All goals");
  const [unit, setUnit] = useState<Interval>("Week");
  const [view, setView] = useState<Milestone | "open" | "all" | "Combinations">("open");
  const start = period === periods[0] ? monday(today) : period === periods[1] ? fourWeeks : first;
  const end = today;
  const filtered = runs.filter(r => (scope === "Everyone" || r.platform === scope.toLowerCase())
    && (goal === "All goals" || goal === r.goal));
  const active = filtered.filter(r => phase(r, today) !== "Analyzed");
  const counts = phases.map(p => active.filter(r => phase(r, today) === p).length);
  const cards = {
    ready: series(filtered, "ready", start, end, unit),
    launched: series(filtered, "launched", start, end, unit),
    analyzed: series(filtered, "analyzed", start, end, unit),
  };
  const visible = view === "open" ? active : view === "all" || view === "Combinations" ? filtered : cards[view].members;

  return <section className="pulse" aria-labelledby="product-pulse">
    <h2 id="product-pulse">Product pulse</h2>
    <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
    <div className="pp-controls">
      <Group label="Period" items={periods} value={period} choose={setPeriod}/>
      <Picker label="Platform" items={["Everyone", "iOS", "Android"]} value={scope} choose={setScope}/>
      <Picker label="Goal" items={["All goals", ...new Set(runs.map(r => r.goal))]} value={goal} choose={setGoal}/>
      <Group label="Interval" items={["Day", "Week"]} value={unit} choose={v => setUnit(v as Interval)}/>
      <span>{short(start)} – {short(end)} · {(Date.parse(end) - Date.parse(start)) / day + 1} days</span>
    </div>
    <div className="pp-grid">
      <button className="pp-card pp-now" onClick={() => setView("open")}>
        <span>In progress now</span><strong>{active.length}</strong><span>Today · not affected by Period</span>
        <span className="pp-stack">{counts.map((n, i) => <i key={i} style={{flex: n, background: colors[i]}}/>)}</span>
        {phases.map((label, i) => label === "Ready for dev" && !counts[i] ? null : <span className="pp-line" key={label}>
          <i style={{background: colors[i]}}/>{label}<b>{counts[i]}</b>
        </span>)}
      </button>
      {keys.map(key => {
        const {bars, peak, total} = cards[key];
        const prefix = unit === "Week" ? "week of " : "";
        return <button key={key} className="pp-card" onClick={() => setView(key)}>
          <span className="pp-line"><i style={{background: tints[key]}}/>{milestones[key]}</span>
          <strong>{total}</strong>
          {key === "ready" && <span>{total ? "Waiting for development · All dates" : "No experiments waiting"}</span>}
          {key !== "ready" && total === 0 && <span>No activity this period</span>}
          <span className="pp-chart" style={{gap: bars.length > 50 ? 0 : 2}}>
            {bars.map(({date, count}) => <span key={date} title={`${prefix}${short(date)} · ${count}`}
              style={{height: count ? Math.max(4, count / peak.count * 56) : 1, background: count ? tints[key] : "#373737"}}>
              {count > 0 && bars.length <= 31 && <span>{count}</span>}
            </span>)}
          </span>
        </button>;
      })}
    </div>
    <div className="pp-controls">
      <Group label="Experiment list" items={["In progress", ...Object.values(milestones), "All", "Combinations"]}
        value={view === "open" ? "In progress" : view === "all" ? "All" : view === "Combinations" ? view : milestones[view]}
        choose={v => setView(keys.find(k => milestones[k] === v) ?? (v === "All" ? "all" : v === "Combinations" ? v : "open"))} />
      {view !== "Combinations" && <span>{visible.length} platform runs · {view === "ready" ? "Waiting for development · All dates" : "Dates in Paris"}</span>}
    </div>
    {view === "Combinations" ? <Combinations runs={runs} scope={scope} goal={goal}/> : <ExperimentRegister runs={visible} today={today}/>}
  </section>;
}
