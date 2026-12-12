"use client";

import { useEffect, useState } from "react";
import type { VersyProductReport } from "@/lib/versy-product-analytics";
import type { VersyProductPeriod } from "@/lib/versy-product-queries";
import { parisDatetimeLocalValue } from "@/lib/app-analytics-time";
import { DashboardCard } from "./DashboardCard";

function Counts({ columns, rows }: { columns: string[]; rows: (string | number)[][] }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No records in this window.</p>;
  return <div className="overflow-x-auto">
    <table className="w-full whitespace-nowrap text-right text-xs tabular-nums">
      <thead><tr>{columns.map((column) => <th key={column} scope="col"
        className="px-2 py-2 font-medium text-muted-foreground first:text-left">{column}</th>)}</tr></thead>
      <tbody>{rows.map(([name, ...counts]) => <tr key={name} className="border-t border-border/50">
        <th scope="row" className="px-2 py-2 text-left font-medium">{name}</th>
        {counts.map((count, i) => <td key={columns[i + 1]} className="px-2 py-2">{count.toLocaleString("en-US")}</td>)}
      </tr>)}</tbody>
    </table>
  </div>;
}

const stamp = (value: string) => parisDatetimeLocalValue(new Date(value)).replace("T", " ");

function ReadingFunnel({ data }: { data: VersyProductReport["activation"] }) {
  const { funnel, retention } = data ?? {};
  const share = (users: number, total: number) => total ? `${(100 * users / total).toFixed(1)}% · ${users.toLocaleString("en-US")} of ${total.toLocaleString("en-US")}` : "Waiting for data";
  return <section className="space-y-2 border-t pt-4">
    <h3 className="text-xs font-semibold">From onboarding to reading · Updated builds only</h3>
    {funnel ? <>
      <p className="text-xs text-muted-foreground">30 days through {funnel.to.slice(0, 10)} UTC · Each step in order within 7 days of starting. Recent users still have time to finish.</p>
      {funnel.started ? <Counts columns={["Step", "Share of starters"]} rows={[
        ["Started onboarding", funnel.started], ["Finished onboarding", share(funnel.completed, funnel.started)],
        ["Read after onboarding", share(funnel.read, funnel.started)],
      ]} /> : <p className="text-xs text-muted-foreground">Waiting for the first production onboarding events.</p>}
    </> : <p className="text-xs text-muted-foreground">Onboarding events are unavailable.</p>}
    {retention ? <>
      <p className="text-xs text-muted-foreground">Reading on the exact day after completing onboarding · Only full UTC days from {retention.from.slice(0, 10)} up to {retention.to.slice(0, 10)}.</p>
      <Counts columns={["Return day", "Readers / eligible users"]} rows={[
        ["Day 1", share(retention.day1.readers, retention.day1.eligible)],
        ["Day 7", share(retention.day7.readers, retention.day7.eligible)],
      ]} />
    </> : <p className="text-xs text-muted-foreground">Reading retention is unavailable.</p>}
  </section>;
}

export function ProductActivity({ report }: { report: VersyProductReport }) {
  const data = report.superwall;
  return <DashboardCard title="Daily use & paywall upgrades" contentClassName="space-y-4 pt-0">
    {data?.status === "ready" ? <>
      <p className="text-xs text-muted-foreground">
        All countries · {stamp(data.windowStart)} to {stamp(data.windowEnd)} Paris · Up to 7 days · Unique users per row
      </p>
      <Counts columns={["Day", "Active", "Home", "Reading", "Saved", "Plan day", "Widget opens", "Reminder opens", "Finished onboarding"]}
        rows={data.days.map((d) => [d.date, d.active, ...[d.home, d.reading, d.saved, d.plans, d.widgets, d.notifications, d.completed]
          .map((n) => d.instrumented ? n : "—")])} />
      <p className="text-xs text-muted-foreground">Active includes sessions and home activity across builds. Reading means 30 seconds on Home or a completed plan day. Other actions require the updated app. A dash means no product events were observed for that row.</p>
      <h3 className="text-xs font-semibold">Paywall activity by placement</h3>
      <Counts columns={["Placement", "Viewed", "Started checkout", "Verified upgrades", "Known free trials"]}
        rows={data.placements.map((p) => [p.placement.replaceAll("_", " "), p.viewers, p.instrumented ? p.checkouts : "—", p.upgrades, p.instrumented ? p.trials : "—"])} />
      <p className="text-xs text-muted-foreground">Views combine historical first views with new impressions. Upgrades include trials and direct purchases. Checkout and trial details require the updated app. Each action uses its own date, so a purchase may follow an earlier view.</p>
    </> : <p className="text-sm text-muted-foreground">Superwall activity is unavailable.</p>}
    <ReadingFunnel data={report.activation} />
    <details className="text-xs">
      <summary className="cursor-pointer font-medium">PostHog feature history</summary>
      {report.status === "ready" || report.status === "empty" ? <>
        <p className="my-2 text-muted-foreground">{stamp(report.windowStart)} to {stamp(report.windowEnd)} Paris · Legacy event definitions</p>
        <Counts columns={["Action", "Users", "Events"]} rows={report.features.map((f) => [f.label, f.users, f.events])} />
      </> : <p className="mt-2 text-muted-foreground">PostHog history is unavailable.</p>}
    </details>
  </DashboardCard>;
}

export default function VersyProductPanel({ period }: { period: VersyProductPeriod }) {
  const [report, setReport] = useState<VersyProductReport | "hidden" | "error" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/analytics/versy-product?platform=ios&period=${period}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (response.status === 401 || response.status === 403) return "hidden" as const;
        if (!response.ok) throw new Error("Product report unavailable");
        return await response.json() as VersyProductReport;
      })
      .then((value) => { if (!controller.signal.aborted) setReport(value); })
      .catch(() => { if (!controller.signal.aborted) setReport("error"); });
    return () => controller.abort();
  }, [period]);
  if (report === "hidden") return null;
  if (!report || report === "error") return <p role="status" className="text-sm text-muted-foreground">
    {report === "error" ? "Product activity is unavailable." : "Loading product activity…"}
  </p>;
  return <ProductActivity report={report} />;
}
