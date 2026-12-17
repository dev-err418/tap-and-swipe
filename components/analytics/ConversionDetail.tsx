import { conversion, minMinutes, minViews, type Platform, type Result } from "@/lib/versy-content/impact";

const decimal = (n: number) => n.toFixed(2);
const installs = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });

export function formatInstalls(value?: number) {
  return value === undefined ? "—" : installs.format(value);
}

export function formatRate(rate?: number) {
  if (rate === undefined) return "—";
  if (rate > 0 && rate < 0.001) return "<0.001%";
  return rate.toFixed(3) + "%";
}

export function ConversionDetail({
  score,
  country,
  platform = "All platforms",
}: {
  score?: Result;
  country?: string;
  platform?: Platform;
}) {
  if (!score) return <p>Awaiting first opens.</p>;
  const estimate = conversion(score, platform);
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
      {estimate ? (
        <>
          <p>
            <b>
              {platform} · {formatRate(estimate.rate)}
            </b>{" "}
            · {formatInstalls(estimate.net)} estimated installs
          </p>
          {(["iOS", "Android"] as const).map((os) => {
            const result = conversion(score, os)!;
            const actual = os === "iOS" ? score.ios : score.android;
            const expected = os === "iOS" ? score.expectedIos : score.expectedAndroid;
            return (
              <p key={os}>
                {os} · {formatRate(result.rate)} · {formatInstalls(result.net)} estimated installs ·{" "}
                {decimal(actual)} weighted opens vs {decimal(expected)} expected
              </p>
            );
          })}
          <p>
            {decimal(score.unknown)} of {decimal(score.ios + score.android)} weighted first opens across both
            platforms have no source.
          </p>
        </>
      ) : (
        <p>
          Estimate needs {minMinutes} matched minutes and {minViews} new views during the first 14 days.
        </p>
      )}
      <small>Both platforms use the same matched Instagram views. First opens approximate installs.</small>
    </div>
  );
}
