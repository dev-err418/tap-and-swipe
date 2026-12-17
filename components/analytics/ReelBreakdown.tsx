import { useState } from "react";
import { Card } from "@/components/ui/card";
import { breakdown } from "@/lib/versy-content/radar";
import type { Result, Platform } from "@/lib/versy-content/impact";
import type { Reel } from "@/lib/versy-content/model";
import { formatInstalls } from "./ConversionDetail";
import { Group } from "./DashboardFilters";
import { number } from "./StudioControls";

const modes = ["CTA & style", "Combinations"];
function decimal(n?: number) {
  if (n === undefined) return "—";
  if (n > 0 && n < 0.1) return "<0.1";
  return n.toLocaleString("en-GB", { maximumFractionDigits: 1 });
}

export function ReelBreakdown({
  rows,
  scores,
  platform,
}: {
  rows: Reel[];
  scores: ReadonlyMap<string, Result>;
  platform: Platform;
}) {
  const [mode, setMode] = useState(modes[0]);
  const sections = breakdown(rows, scores, mode === modes[1], platform);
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
              <th scope="col">Per 10k views</th>
              <th scope="col">Est. conversion</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ name, total, eligible, matched, downloads, rate }) => (
              <tr key={name}>
                <th scope="row">
                  {name}
                  <small>
                    {eligible} of {total} Reels · {number(matched)} matched views
                  </small>
                </th>
                <td>
                  {eligible} / {total}
                </td>
                <td>{matched ? number(matched) : "—"}</td>
                <td>{formatInstalls(downloads)}</td>
                <td>{decimal(rate === undefined ? undefined : rate * 100)}</td>
                <td>
                  <div className="rr-ratio">
                    <span aria-hidden="true">
                      {rate !== undefined && <i style={{ width: peak ? (rate * 100) / peak + "%" : "0%" }} />}
                    </span>
                    <strong title={rate === 0 ? "No lift above baseline" : undefined}>
                      {rate === undefined
                        ? "—"
                        : rate > 0 && rate < 0.001
                          ? "<0.001%"
                          : rate.toFixed(3) + "%"}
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
