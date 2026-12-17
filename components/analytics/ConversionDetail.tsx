import { conversion, minMinutes, minViews, type Result } from "@/lib/versy-content/impact";

const decimal = (n: number) => n.toFixed(2);
export function rateLabel(score?: Result) {
  const estimate = conversion(score);
  if (!estimate) return "—";
  return estimate.net > 0 ? estimate.rate.toFixed(3) + "%" : "No lift";
}

export function ConversionDetail({ score, country }: { score?: Result; country?: string }) {
  if (!score) return <p>Awaiting first opens.</p>;
  const estimate = conversion(score);
  return (
    <div>
      <p>
        {country} · {score.minutes.toLocaleString("en-GB")} matched minutes ·{" "}
        {score.views.toLocaleString("en-GB")} new views
      </p>
      {estimate ? (
        <>
          <p>
            <b>{rateLabel(score)} estimated conversion</b> · {decimal(estimate.net)} first opens relative to
            baseline
          </p>
          <p>
            iOS · {decimal(score.ios)} weighted opens vs {decimal(score.expectedIos)} expected ·{" "}
            {decimal(10000 * estimate.ios / score.views)} extra opens per 10,000 views
          </p>
          <p>
            Android · {decimal(score.android)} weighted opens vs {decimal(score.expectedAndroid)} expected ·{" "}
            {decimal(10000 * estimate.android / score.views)} extra opens per 10,000 views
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
