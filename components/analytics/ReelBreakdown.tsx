import { useState } from "react";
import { Card } from "@/components/ui/card";
import { breakdown } from "@/lib/versy-content/radar";
import type { Result, Platform } from "@/lib/versy-content/impact";
import type { Reel } from "@/lib/versy-content/model";
import type { Benchmarks } from "@/lib/versy-content/proceeds";
import { formatInstalls, formatUSD, formatRate } from "./ConversionDetail";
import { Group } from "./DashboardFilters";
import { number } from "./StudioControls";

const modes = ["CTA & style", "Combinations"];
export function ReelBreakdown({
  rows,
  scores,
  platform,
  benchmarks,
}: {
  rows: Reel[];
  scores: ReadonlyMap<string, Result>;
  platform: Platform;
  benchmarks?: Benchmarks;
}) {
  const [mode, setMode] = useState(modes[0]);
  const sections = breakdown(rows, scores, mode === modes[1], platform, benchmarks);
  const peak = Math.max(0, ...sections.flatMap((s) => s.groups.map((g) => g.rate ?? 0)));
  return (
    <Card className="pp-frame rr-breakdown gap-0 py-0" aria-label="Download conversion breakdown">
      <div className="pp-controls">
        <h2>Download conversion</h2>
        <Group label="Breakdown" items={modes} value={mode} choose={setMode} />
      </div>
      {sections.length === 0 && <p>No published Reels in this period.</p>}
      {sections.map(({ title, market, groups }) => (
        <table key={market + title} aria-label={market + " · " + title}>
          <thead>
            <tr>
              <th scope="col">
                {title} <span>{market}</span>
              </th>
              <th scope="col" title="Reels with a conversion estimate / published Reels">
                Matched Reels
              </th>
              <th scope="col">Matched views</th>
              <th scope="col">Est. installs</th>
              <th scope="col" title="Estimated eight-day net proceeds per install">
                Est. APPU
              </th>
              <th scope="col" title="Estimated eight-day net proceeds in USD">
                Est. net $
              </th>
              <th scope="col">Est. conversion</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ name, total, eligible, matched, downloads, rate, appu, proceeds }) => (
              <tr key={name}>
                <th scope="row">
                  {name}
                  <small>
                    {eligible} of {total} Reels · {number(matched)} matched views
                  </small>
                  <small className="rr-mobile-value">
                    APPU {formatUSD(appu)} · Net {formatUSD(proceeds)}
                  </small>
                </th>
                <td>
                  {eligible} / {total}
                </td>
                <td>{matched ? number(matched) : "—"}</td>
                <td>{formatInstalls(downloads)}</td>
                <td>{formatUSD(appu)}</td>
                <td>{formatUSD(proceeds)}</td>
                <td>
                  <div className="rr-ratio">
                    <span aria-hidden="true">
                      {rate !== undefined && <i style={{ width: peak ? (rate * 100) / peak + "%" : "0%" }} />}
                    </span>
                    <strong title={rate === 0 ? "No lift above baseline" : undefined}>
                      {formatRate(rate)}
                    </strong>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </Card>
  );
}
