"use client";

import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { day, iso, monday, short, series, milestones, phase, phases, type Interval, type Milestone } from "@/lib/product-pulse";
import type { LabRun } from "@/lib/versy-lab";
import { DashboardTools } from "./DashboardTools";
import { ExperimentRegister } from "./ExperimentRegister";

const colors = ["light-dark(#ccc, #505050)", "light-dark(#aaa, #666)", "#7b7b7b", "light-dark(#626262, #aaa)", "light-dark(#414141, #ccc)"];
const tints = { ready: "var(--chart-1)", launched: "var(--chart-2)", analyzed: "var(--chart-3)" };
const periods = ["This week", "Last 4 weeks", "Since Lab started"];
const keys = Object.keys(milestones) as Milestone[];

type FilterProps = { items: string[]; value: string; choose: (value: string) => void; label: string };

function Group({items, value, choose, label}: FilterProps) {
  return <ToggleGroup type="single" size="sm" spacing={0.5} aria-label={label} value={value}
    onValueChange={next => { if (next) choose(next); }}
    className="pp-options max-w-full flex-wrap">
    {items.map(item => <ToggleGroupItem key={item} value={item}
      className="pp-choice px-2.5 text-[13px] text-muted-foreground max-sm:px-1.5 max-sm:text-xs">
      {item}
    </ToggleGroupItem>)}
  </ToggleGroup>;
}

function Picker({items, value, choose, label}: FilterProps) {
  return <Select value={value} onValueChange={choose}>
    <SelectTrigger aria-label={label} size="sm" className="rounded-lg border-border px-2.5 text-[13px] text-card-foreground shadow-none hover:bg-muted">
      <SelectValue>{value}</SelectValue>
    </SelectTrigger>
    <SelectContent align="start" className="pp-frame bg-card">
      {items.map(item => <SelectItem key={item} value={item} className="pp-choice h-9 text-[13px]">{item}</SelectItem>)}
    </SelectContent>
  </Select>;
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
  const [view, setView] = useState<Milestone | "open" | "all">("open");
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
  const visible = view === "open" ? active : view === "all" ? filtered : cards[view].members;

  return <section className="pulse" aria-labelledby="product-pulse">
    <header className="pp-heading">
      <div>
        <h2 id="product-pulse" className="scroll-mt-6" tabIndex={-1}>Product pulse</h2>
        <p className="pp-caption">Experiments we get ready, launch and analyze.</p>
      </div>
      <DashboardTools/>
    </header>
    <div className="pp-frame pp-overview">
      <div className="pp-controls">
        <Group label="Period" items={periods} value={period} choose={setPeriod}/>
        <Picker label="Platform" items={["Everyone", "iOS", "Android"]} value={scope} choose={setScope}/>
        <Picker label="Goal" items={["All goals", ...new Set(runs.map(r => r.goal))]} value={goal} choose={setGoal}/>
        <Group label="Interval" items={["Day", "Week"]} value={unit} choose={v => setUnit(v as Interval)}/>
        <span className="pp-meta"><CalendarDays size={14} aria-hidden/>{short(start)} – {short(end)} · {(Date.parse(end) - Date.parse(start)) / day + 1} days · Paris</span>
      </div>
      <div className="pp-grid">
        <Card className="pp-card gap-0 py-0 shadow-none ring-0">
          <button type="button" className="pp-now" aria-pressed={view === "open"} onClick={() => setView("open")}>
            <span className="pp-line" title="Today · not affected by Period">In progress now</span>
            <strong>{active.length}</strong>
            <span className="pp-stack">{counts.map((n, i) => <i key={i} style={{flex: n, background: colors[i]}}/>)}</span>
            {phases.map((label, i) => label === "Ready for dev" && !counts[i] ? null : <span className="pp-line" key={label}>
              <i style={{background: colors[i]}}/>{label}<b>{counts[i]}</b>
            </span>)}
          </button>
        </Card>
        {keys.map(key => {
          const {bars, peak, total} = cards[key];
          const prefix = unit === "Week" ? "week of " : "";
          return <Card key={key} className="pp-card gap-0 py-0 shadow-none ring-0">
            <button type="button" aria-pressed={view === key} onClick={() => setView(key)}>
              <span className="pp-line"><i style={{background: tints[key]}}/>{milestones[key]}</span>
              <strong>{total}</strong>
              {key === "ready" && <span>{total ? "Waiting for development · All dates" : "No experiments waiting"}</span>}
              {key !== "ready" && total === 0 && <span>No activity this period</span>}
              <span className="pp-chart" style={{gap: bars.length > 50 ? 0 : 2}}>
                {bars.map(({date, count}) => <span key={date} title={`${prefix}${short(date)} · ${count}`}
                  style={{height: count ? Math.max(4, count / peak.count * 56) : 1, background: count ? tints[key] : "var(--border)"}}>
                  {count > 0 && bars.length <= 31 && <span>{count}</span>}
                </span>)}
              </span>
            </button>
          </Card>;
        })}
      </div>
    </div>
    <ExperimentRegister runs={visible} today={today} toolbar={<div className="pp-controls">
      <Group label="Experiment list" items={["In progress", ...Object.values(milestones), "All"]}
        value={view === "open" ? "In progress" : view === "all" ? "All" : milestones[view]}
        choose={v => setView(keys.find(k => milestones[k] === v) ?? (v === "All" ? "all" : "open"))} />
      <span className="pp-meta" aria-live="polite">{visible.length} platform {visible.length === 1 ? "run" : "runs"}{view === "ready" && " · All dates"}</span>
    </div>}/>
  </section>;
}
