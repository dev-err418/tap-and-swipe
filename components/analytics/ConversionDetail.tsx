import { conversion, minMinutes, minViews, type Result } from "@/lib/versy-content/impact";

import { date } from "./StudioControls";

export function peakLabel(peak: NonNullable<Result["peak"]>) {
  const net = peak.opens - peak.expected;
  return net > 0 ? ((net * 100) / peak.views).toFixed(3) + "%" : "No lift";
}

const decimal = (n: number) => n.toFixed(2);
export function rateLabel(score?: Result) {
  const estimate = conversion(score);
  if (!estimate) return "—";
  return estimate.net > 0 ? estimate.rate.toFixed(3) + "%" : "No lift";
}

export function ConversionDetail({ score, country }: { score?: Result; country?: string }) {
  if (!score) return <p>Awaiting first opens.</p>;
  const estimate = conversion(score);
  const peak = score.peak;
  const minutes = score.minutes - (score.chartHours ?? 0) * 60;
  return (
    <div>
      <p>
        {country} ·{" "}
        {[
          score.chartHours && score.chartHours + " chart hours",
          minutes && minutes.toLocaleString("en-GB") + " live minutes",
        ]
          .filter(Boolean)
          .join(" + ") || "No matches"}{" "}
        · {score.views.toLocaleString("en-GB")} new views
      </p>
      {peak && (
        <p>
          <b>Busiest 3 h · {peakLabel(peak)}</b> · from {date(peak.start)} Paris ·{" "}
          {peak.views.toLocaleString("en-GB")} views · {decimal(peak.opens)} weighted first opens vs{" "}
          {decimal(peak.expected)} expected
        </p>
      )}
      {estimate ? (
        <>
          <p>
            <b>Overall · {rateLabel(score)}</b> · {decimal(estimate.net)} first opens relative to baseline
          </p>
          <p>
            iOS · {decimal(score.ios)} weighted opens vs {decimal(score.expectedIos)} expected ·{" "}
            {decimal((10000 * estimate.ios) / score.views)} extra opens per 10,000 views
          </p>
          <p>
            Android · {decimal(score.android)} weighted opens vs {decimal(score.expectedAndroid)} expected ·{" "}
            {decimal((10000 * estimate.android) / score.views)} extra opens per 10,000 views
          </p>
          <p>
            {decimal(score.unknown)} of {decimal(score.ios + score.android)} weighted first opens have no
            source.
          </p>
        </>
      ) : (
        <p>
          Estimate needs {minMinutes} matched minutes and {minViews} new views during the first 14 days.
        </p>
      )}
      <small>
        First opens are a proxy for downloads. Other traffic and reporting delays can affect this estimate.
      </small>
    </div>
  );
}
