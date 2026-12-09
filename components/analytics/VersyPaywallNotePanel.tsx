"use client";

import { useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DashboardCard } from "./DashboardCard";
import { JourneyVersionComparison } from "./UserJourneyFunnel";
import { VERSY_NOTE_FLOWS, type VersyNoteD8Row, type VersyNoteReport } from "@/lib/versy-paywall-note";
import { experimentCohortLabel } from "@/lib/app-experiment-cohort";
import type { VersyAnalyticsPlatform } from "@/lib/versy-analytics-platform";
import { isVersyScrollRoute } from "@/lib/versy-onboarding-routes";

const integer = new Intl.NumberFormat("en-US");
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export default function VersyPaywallNotePanel({ report, runSource, country = "all", platform = "ios" }: {
  report: VersyNoteReport; runSource?: VersyNoteReport; country?: string; platform?: VersyAnalyticsPlatform;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const openPreview = (key: string, trigger: HTMLButtonElement) => {
    previewTrigger.current = trigger;
    setPreview(key);
  };
  const withNote = preview === "note" || !!preview?.endsWith("_note");
  const isFrance = platform === "ios" && country === "FR";
  const showFrance = platform === "ios" && (isFrance || country === "all");
  return <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
    {platform === "ios" ? <DashboardCard id="versy-team-note-test" title="Team note A/B test" contentClassName="space-y-4 pt-0"
      action={<span className="text-xs text-muted-foreground">{experimentCohortLabel("versy")}</span>}>
      {report.day8 ? <>
        <p className="text-xs text-muted-foreground">
          D8 APPU divides net proceeds from the first eight days after enrollment at Reviews by randomized users with eight full days of follow-up. Non-payers count.
        </p>
        {report.day8.warnings.map((warning) => <p key={warning} role="status" className="text-xs text-muted-foreground">{warning}</p>)}
        {showFrance && <NoteDay8Table title="France restart · 2:1" subtitle="⅓ No Note · ⅔ Note"
          rows={report.day8.france} openPreview={openPreview} />}
        <NoteDay8Table title={isFrance ? "Original France test · 50/50" : "50/50 test"}
          subtitle={country === "all" ? "Includes earlier France assignments" : undefined}
          rows={report.day8.fiftyFifty} openPreview={openPreview} />
      </> : <p role="status" className="text-xs text-muted-foreground">Day-eight results will appear after the next refresh.</p>}
    </DashboardCard> : <>
      <DashboardCard title="Paywall flows · note variants" contentClassName="pt-0"
        action={<span className="text-xs text-muted-foreground">{experimentCohortLabel("versy")}</span>}>
        <JourneyVersionComparison cohorts={report.flows.rows} rowLabels={report.flows.labels} rowHeading="Flow"
          allUsersOnly showAppuComparison showArpuGraph showDay8 showInstallPaid showRefundRate onRowClick={openPreview}
          showRunDuration runRows={runSource?.flows.rows} />
      </DashboardCard>
      <DashboardCard title="Team note A/B test" contentClassName="pt-0">
        <JourneyVersionComparison cohorts={report.overall.rows} rowLabels={report.overall.labels} rowHeading="Note treatment"
          allUsersOnly showAppuComparison showArpuGraph showDay8 showInstallPaid showRefundRate onRowClick={openPreview}
          showRunDuration runRows={runSource?.overall.rows} />
        <section className="mt-4 space-y-3 border-t border-foreground/[0.08] pt-4">
          <h3 className="text-xs font-semibold">Old note vs new note</h3>
          <ImageComparison report={report} runSource={runSource} />
        </section>
      </DashboardCard>
    </>}
    {platform === "ios" && <DashboardCard title="Old note vs new note" contentClassName="pt-0"
      action={<span className="text-xs text-muted-foreground">Note viewers only · Before/after · Booked proceeds</span>}>
      <ImageComparison report={report} runSource={runSource} />
    </DashboardCard>}
    <DialogContent className="max-h-[95dvh] overflow-auto sm:max-w-3xl"
      onCloseAutoFocus={(event) => { event.preventDefault(); previewTrigger.current?.focus(); }}>
      <DialogHeader><DialogTitle>{withNote ? "Reviews → note → paywall" : "Reviews → paywall"}</DialogTitle>
        <DialogDescription>Both variants show reviews. The note arm also shows the team note before the paywall. Screens shown in English.</DialogDescription>
      </DialogHeader>
      <div className="flex gap-4 overflow-x-auto">
        {["reviews", ...(withNote ? ["team-note"] : [])].map((screen, index) => <figure key={screen} className="min-w-0 flex-1">
          <figcaption className="mb-2 text-xs text-muted-foreground">{index + 1}. {screen === "reviews" ? "Existing reviews" : "A note from the team"}</figcaption>
          <Image src={`/analytics/versy/paywall-note/${screen}.jpg`} alt={`Versy ${screen === "reviews" ? "existing reviews" : "team note"} screen`} width={368} height={800}
            className="mx-auto max-h-[65vh] w-auto rounded-2xl object-contain" />
        </figure>)}
      </div>
    </DialogContent>
  </Dialog>;
}

function NoteDay8Table({ title, subtitle, rows, openPreview }: {
  title: string; subtitle?: string; rows: VersyNoteD8Row[];
  openPreview: (key: string, trigger: HTMLButtonElement) => void;
}) {
  const populatedFlows = new Set(rows.filter((row) => row.enrolled > 0).map((row) => row.flow));
  const hasUsers = populatedFlows.size > 0;
  const partialFollowUp = rows.some((row) => row.flow === null && row.enrolled > 0 && row.mature === 0);
  return <section className="space-y-2">
    <div className="flex flex-wrap items-baseline gap-x-3">
      <h3 className="text-xs font-semibold">{title}</h3>
      {subtitle && <span className="text-xs text-muted-foreground">{subtitle}</span>}
    </div>
    {!hasUsers ? <p role="status" className="text-xs text-muted-foreground">No randomized assignments for this audience.</p> : <>
      {partialFollowUp && <p role="status" className="text-xs text-muted-foreground">Waiting for eight full days of follow-up.</p>}
      {rows.some((row) => row.proceeds === null) && <p role="status" className="text-xs text-muted-foreground">Some day-eight transaction amounts are unavailable.</p>}
      <div role="region" aria-label={title} tabIndex={0} className="min-w-0 overflow-x-auto rounded-xl border border-foreground/[0.06]">
        <table className="w-full min-w-max text-left text-xs tabular-nums">
          <caption className="sr-only">{title} · day-eight results by flow</caption>
          <thead className="bg-analytics-subtle text-muted-foreground"><tr>
            <th scope="col" className="px-4 py-3 font-medium">Flow</th>
            <th scope="col" className="px-4 py-3 font-medium">Variant</th>
            {["Enrolled", "D8 users", "D8 trials", "D8 paid users", "D8 net proceeds", "D8 APPU"].map((heading) =>
              <th key={heading} scope="col" className="whitespace-nowrap px-4 py-3 text-right font-medium">{heading}</th>)}
          </tr></thead>
          <tbody>{rows.filter((row) => populatedFlows.has(row.flow)).map((row) => {
            const label = VERSY_NOTE_FLOWS.find(({ key }) => key === row.flow)?.label ?? "All flows";
            const arm = row.arm === "note" ? "Note" : "No Note";
            const preview = row.flow ? `${row.flow}${row.arm === "note" ? "_note" : ""}` : null;
            const retired = row.flow !== null && isVersyScrollRoute(row.flow);
            const proceeds = row.mature > 0 ? row.proceeds : null;
            return <tr key={`${row.flow}-${row.arm}`} className={`border-t border-foreground/[0.06]${retired ? " analytics-hatched-row" : ""}`}>
              <th scope="row" className="whitespace-nowrap px-4 py-3 font-medium">{label}{retired && <span className="ml-1 text-muted-foreground">· Retired</span>}</th>
              <td className="whitespace-nowrap px-4 py-3">{preview
                ? <button type="button" className="underline decoration-foreground/30 underline-offset-4"
                  aria-label={`View screens for ${label} · ${arm}`}
                  onClick={(event) => openPreview(preview, event.currentTarget)}>{arm}</button>
                : arm}</td>
              <NoteValue>{integer.format(row.enrolled)}</NoteValue>
              <NoteValue>{integer.format(row.mature)}</NoteValue>
              <NoteValue>{row.mature ? integer.format(row.trials) : "—"}</NoteValue>
              <NoteValue>{proceeds !== null ? integer.format(row.paid) : "—"}</NoteValue>
              <NoteValue>{proceeds !== null ? dollars.format(proceeds) : "—"}</NoteValue>
              <NoteValue emphasized>{proceeds !== null ? dollars.format(proceeds / row.mature) : "—"}</NoteValue>
            </tr>;
          })}</tbody>
        </table>
      </div>
    </>}
  </section>;
}

function NoteValue({ children, emphasized = false }: { children: ReactNode; emphasized?: boolean }) {
  return <td className={`whitespace-nowrap px-4 py-3 text-right${emphasized ? " font-semibold" : ""}`}>{children}</td>;
}

function ImageComparison({ report, runSource }: { report: VersyNoteReport; runSource?: VersyNoteReport }) {
  if (!report.imageVersions || report.imageVersions.status === "unavailable") {
    return <p role="status" className="py-2 text-xs text-muted-foreground">Note image reporting is unavailable. Refresh to retry.</p>;
  }
  return <>
    {report.imageVersions.warnings.map((warning) => <p key={warning} role="status" className="text-xs text-muted-foreground">{warning}</p>)}
    <JourneyVersionComparison cohorts={report.imageVersions.rows} rowLabels={report.imageVersions.labels} rowHeading="Note image"
      allUsersOnly showInstallPaid showRefundRate showRunDuration runRows={runSource?.imageVersions?.rows} />
  </>;
}
