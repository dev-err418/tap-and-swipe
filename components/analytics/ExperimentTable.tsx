import { useId, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { LabRun } from "@/lib/versy-lab";
import type { ArmResult, RetentionMetrics } from "@/lib/versy-lab-report";
import type { LabReadiness, LiftPreview } from "@/lib/versy-lab-readiness";
import { VERSY_ANDROID_RECOVERY_PRICES, VERSY_ANDROID_YEARLY_PRICES } from "@/lib/versy-android-experiments";

const count = (n?: number) => n == null ? "—" : n.toLocaleString("en-US");
const labels = { APPU: "D8 net APPU", Retention: "Active days", "Widget opt-in": "D7 install rate" };
const names: Record<string, string> = {
  bible_widget: "Full", bible_widget_shorter: "Shorter", verso: "Verso",
  legacy_half_phone: "Original guide", continuous_lock_screen: "Lock screen guide",
};

export function variantName(run: LabRun, key: string) {
  if (run.report === "pricing") {
    if (run.platform === "ios") return key.replace(/^eur_(\d+)_(\d+)$/, "€$1.$2");
    const prices = run.id.includes("recovery") ? VERSY_ANDROID_RECOVERY_PRICES : VERSY_ANDROID_YEARLY_PRICES;
    return prices.find(price => price.key === key)?.label.split("/")[0] ?? key;
  }
  if (key === "control") return run.report === "paywalls" ? "No note" : "Original";
  return names[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replaceAll("_", " ");
}

function format(goal: LabRun["goal"], value: number, difference = false) {
  const sign = value < 0 ? "−" : value > 0 && difference ? "+" : "";
  const n = Math.abs(value);
  if (goal === "APPU") return sign + "$" + n.toFixed(3);
  if (goal === "Retention") return sign + n.toFixed(2) + (difference ? " d" : "");
  return sign + (n * 100).toFixed(2) + (difference ? " pp" : "%");
}

function primaryValue(goal: LabRun["goal"], row?: ArmResult) {
  if (!row?.eligible) return null;
  const total = goal === "APPU" ? row.proceeds : goal === "Retention" ? row.retention?.activeDays : row.successes;
  return total == null ? null : total / row.eligible;
}

// A mirrored normal density from −3 to +3 standard errors. Scale the same
// silhouette for every arm, keeping zero fixed at the center of the plot.
const curve = Array.from({length: 61}, (_, i) => {
  const z = i / 10 - 3;
  return {z, height: 11 * Math.exp(-z * z / 2)};
});
const density = "M" + curve.map(p => [p.z, 14 - p.height]).join(" L") +
  " L" + [...curve].reverse().map(p => [p.z, 14 + p.height]).join(" L") + " Z";

function LiftBar({goal, preview, extent, control}: {
  goal: LabRun["goal"]; preview?: LiftPreview; extent: number; control: boolean;
}) {
  const id = useId();
  const shift = preview ? 196 * preview.difference / extent : 0;
  const spread = preview ? 196 * preview.standardError / extent : 0;
  const zero = spread ? Math.max(0, Math.min(1, .5 - shift / (6 * spread))) : .5;
  const value = preview ? format(goal, preview.difference, true) : "";
  const description = control ? "Control · zero difference" : !preview ? "No estimate available yet" :
    `Observed difference from control: ${value}. Red is lower, green is higher. The curve shows approximate uncertainty, not a winner.`;
  return <div className="pp-lift" title={description} role="img" aria-label={description}>
    <span className={shift > 0 ? "pp-up" : shift < 0 ? "pp-down" : undefined}>{value}</span>
    <svg aria-hidden="true" viewBox="0 0 400 28" preserveAspectRatio="none">
      <path d="M0 14H400" stroke="var(--pp-track)" strokeWidth="2"/>
      {preview && <>
        <defs>
          <linearGradient id={id}>
            <stop offset={zero} stopColor="#ed6876"/><stop offset={zero} stopColor="#2cbc8b"/>
          </linearGradient>
        </defs>
        <path d={density} transform={`translate(${200 + shift} 0) scale(${spread} 1)`}
          fill={`url(#${id})`}/>
      </>}
      <path d="M200 0V28" stroke="var(--ring)" strokeDasharray="3 2" vectorEffect="non-scaling-stroke"/>
      {preview && <line x1={200+shift} x2={200+shift} y1="3" y2="25" stroke="var(--pp-strong)" strokeWidth="1.5" vectorEffect="non-scaling-stroke"/>}
    </svg>
  </div>;
}

export const ratio = (n?:number,d?:number) => !d || n == null ? null : n/d;
export function bestValues<T>(rows: T[], read: (row:T) => number | null, lower = false) {
  const values = rows.map(read).filter((v): v is number => v != null && Number.isFinite(v));
  const best = lower ? Math.min(...values) : Math.max(...values);
  return (row:T) => values.length > 1 && read(row) === best ? "pp-best" : undefined;
}

const returned = (metric?: RetentionMetrics["d1"]) => !metric?.eligible ? "—" :
  <>{(100 * metric.returned / metric.eligible).toFixed(1)}%<small>{count(metric.returned)} / {count(metric.eligible)}</small></>;

type Metric = [string, (row: ArmResult) => ReactNode, ((row: ArmResult) => number | null)?, boolean?];
function secondary(run: LabRun, targets: LabReadiness["targets"]): Metric[] {
  const columns: Metric[] = [
    ["Exposed", r => count(r.users)],
    ["Eligible / target", r => <>{count(r.eligible)} <span>/ {count(targets[r.variant])}</span></>],
  ];
  if (run.goal === "Retention") {
    columns.push(
      ["D1 return", r => returned(r.retention?.d1), r => ratio(r.retention?.d1.returned,r.retention?.d1.eligible)],
      ["D7 return", r => returned(r.retention?.d7), r => ratio(r.retention?.d7.returned,r.retention?.d7.eligible)],
      ["Sessions / day", r => r.retention && r.eligible ? (r.retention.sessions / (7*r.eligible)).toFixed(2) : "—",
        r => ratio(r.retention?.sessions,7*r.eligible)],
      ["Reading days", r => r.retention?.reading.eligible
        ? <>{(r.retention.reading.days / r.retention.reading.eligible).toFixed(2)}<small>n = {count(r.retention.reading.eligible)}</small></> : "—",
        r => ratio(r.retention?.reading.days,r.retention?.reading.eligible)],
    );
  } else if (run.goal === "Widget opt-in") {
    columns.push(["Installs", r => count(r.successes)]);
  }
  function rate(label:string, read:(r:ArmResult)=>number|null, lower=false): Metric {
    return [label, r => {
      const rate = read(r);
      return rate == null ? "—" : (100*rate).toFixed(2)+"%";
    },read,lower];
  }
  columns.push(
    rate("Trial start", r => ratio(r.early?.trials,r.early?.users)),
    rate("Initial conversion", r => ratio(r.early?.direct,r.early?.users)),
    rate("Paid rate", r => ratio(r.day8?.paid,r.day8?.users)),
    rate("Refund rate", r => ratio(r.refunds?.refunded,r.refunds?.paid),true),
  );
  return columns;
}

export function ExperimentTable({run, rows, targets, previews, loading = false}: {
  run: LabRun; rows: ArmResult[]; targets: LabReadiness["targets"]; previews: LabReadiness["previews"]; loading?: boolean;
}) {
  const control = run.plan!.control;
  const variants = [control, ...Object.keys(run.variants).filter(id => id !== control)];
  const arms = rows.filter(r => r.experiment === run.id && variants.includes(r.variant));
  const best = bestValues(arms, r => primaryValue(run.goal,r));
  const metrics = secondary(run, targets).map(([label,render,value,lower]) =>
    ({label,render,highlight:value && bestValues(arms,value,lower)}));
  const hints: Record<string,string> = {
    "Trial start":"Users who started a trial in the first 24 hours / users with 24 hours of follow-up",
    "Initial conversion":"Users who paid directly in the first 24 hours / users with 24 hours of follow-up",
    "Paid rate":"Direct and converted trial payers within eight days / users with eight days of follow-up",
    "Refund rate":"Distinct refunded payers / distinct payers since assignment",
  };
  const extent = Math.max(0, ...Object.values(previews).map(p => Math.abs(p.difference) + 3*p.standardError));
  const placeholder = loading ? <Skeleton aria-hidden="true"/> : null;
  return <div className={run.goal === "Retention" ? "pp-results pp-weekly" : "pp-results"} aria-busy={loading}>
    {loading && <span role="status" className="sr-only">Loading experiment data…</span>}
    <Table className="pp-main text-xs" aria-label={run.title + " by variant"}>
      <TableHeader><TableRow>
        <TableHead scope="col">Variant</TableHead>
        <TableHead scope="col">{labels[run.goal]}</TableHead>
        <TableHead scope="col" className="pp-axis" aria-label="Estimated difference"/>
        {metrics.map(({label}) => <TableHead scope="col" title={hints[label]} key={label}>{label}</TableHead>)}
      </TableRow></TableHeader>
      <TableBody>{variants.map(id => {
        const row = arms.find(r => r.variant === id);
        const value = primaryValue(run.goal,row);
        return <TableRow key={id}>
          <TableHead scope="row">{variantName(run,id)}<small>{+run.variants[id].toFixed(2)}%{id === control && " · Control"}</small></TableHead>
          <TableCell className={row && best(row) ? "pp-primary pp-best" : "pp-primary"} data-label={labels[run.goal]}>{placeholder ?? (value == null ? "—" : format(run.goal,value))}</TableCell>
          <TableCell className="pp-plot">{placeholder ?? <LiftBar goal={run.goal} control={id===control} preview={previews[id]} extent={extent}/>}</TableCell>
          {metrics.map(({label,render,highlight}) => <TableCell className={row && highlight?.(row)} data-label={label} key={label}>{placeholder ?? (row ? render(row) : "—")}</TableCell>)}
        </TableRow>;
      })}</TableBody>
    </Table>
    <Table className="pp-support text-xs" aria-label={run.title + " supporting metrics"}>
      <TableHeader><TableRow><TableHead scope="col">Metric</TableHead>{variants.map(id => <TableHead scope="col" key={id}>{variantName(run,id)}</TableHead>)}</TableRow></TableHeader>
      <TableBody>{metrics.map(({label,render,highlight}) => <TableRow key={label}>
        <TableHead scope="row" title={hints[label]}>{label}</TableHead>
        {variants.map(id => {
          const row = arms.find(r => r.variant === id);
          return <TableCell key={id} className={row && highlight?.(row)}>{placeholder ?? (row ? render(row) : "—")}</TableCell>;
        })}
      </TableRow>)}</TableBody>
    </Table>
  </div>;
}
