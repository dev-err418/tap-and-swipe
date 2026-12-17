import { Card } from "@/components/ui/card";
import { short, type Interval } from "@/lib/product-pulse";

export function PulseActivityCard({
  label,
  tint,
  selected,
  choose,
  unit,
  total,
  bars,
  peak,
  note,
  loading,
}: {
  label: string;
  tint: string;
  selected: boolean;
  choose: () => void;
  unit: Interval;
  total: number;
  bars: { date: string; count: number }[];
  peak: { count: number };
  note?: string;
  loading?: boolean;
}) {
  const prefix = unit === "Week" ? "week of " : "";
  return (
    <Card className="pp-card gap-0 py-0 shadow-none ring-0">
      <button type="button" aria-pressed={selected} onClick={choose}>
        <span className="pp-line">
          <i style={{ background: tint }} />
          {label}
        </span>
        <strong>{loading ? "—" : total}</strong>
        {!loading && (note || total === 0) && <span>{note ?? "No activity this period"}</span>}
        <span className="pp-chart" style={{ gap: bars.length > 50 ? 0 : 2 }}>
          {bars.map(({ date, count }) => (
            <span
              key={date}
              title={`${prefix}${short(date)} · ${count}`}
              style={{
                height: count ? Math.max(4, (count / peak.count) * 56) : 1,
                background: count ? tint : "var(--border)",
              }}
            >
              {count > 0 && bars.length <= 31 && <span>{count}</span>}
            </span>
          ))}
        </span>
      </button>
    </Card>
  );
}
