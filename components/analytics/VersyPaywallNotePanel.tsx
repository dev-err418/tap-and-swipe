"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DashboardCard } from "./DashboardCard";
import { JourneyVersionComparison } from "./UserJourneyFunnel";
import type { VersyNoteReport } from "@/lib/versy-paywall-note";
import { experimentCohortLabel } from "@/lib/app-experiment-cohort";
import type { VersyAnalyticsPlatform } from "@/lib/versy-analytics-platform";
import { isVersyScrollRoute } from "@/lib/versy-onboarding-routes";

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
  const scrollRows = platform === "ios" ? report.flows.rows
    .filter(({ version }) => isVersyScrollRoute(version.replace(/_note$/, ""))).map(({ version }) => version) : [];
  return <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
    <DashboardCard title="Paywall flows · note variants" contentClassName="pt-0"
      action={<span className="text-xs text-muted-foreground"
        title="These results compare observed proceeds across flows and include historical users.">
        {scrollRows.length > 0 && "Hatched rows are retired · "}{experimentCohortLabel("versy")}
      </span>}>
      <JourneyVersionComparison cohorts={report.flows.rows} rowLabels={report.flows.labels} rowHeading="Flow"
        allUsersOnly showAppuComparison showArpuGraph showInstallPaid showRefundRate onRowClick={openPreview}
        historicalRows={scrollRows} showRunDuration runRows={runSource?.flows.rows} />
    </DashboardCard>
    <DashboardCard id={platform === "ios" ? "versy-team-note-test" : undefined} title="Team note A/B test" contentClassName="pt-0"
      action={isFrance && <span className="text-xs text-muted-foreground">France · 2/3 with note · 1/3 without</span>}>
      {!isFrance && <JourneyVersionComparison cohorts={report.overall.rows} rowLabels={report.overall.labels}
        rowHeading={showFrance ? "50/50 cohorts" : "Note treatment"}
        allUsersOnly showAppuComparison showArpuGraph showInstallPaid showRefundRate onRowClick={openPreview} showRunDuration runRows={runSource?.overall.rows} />}
      {showFrance && (report.france
        ? <JourneyVersionComparison cohorts={report.france.rows} rowLabels={report.france.labels} rowHeading={isFrance ? "Note treatment" : "France 2:1 test"}
            allUsersOnly showAppuComparison showArpuGraph showInstallPaid showRefundRate onRowClick={openPreview} showRunDuration runRows={runSource?.france?.rows} />
        : <p role="status" className="py-2 text-sm text-muted-foreground">France test results will appear after the next refresh.</p>)}
      <section className="mt-4 space-y-3 border-t border-foreground/[0.08] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-xs font-semibold text-foreground">Old note vs new note</h3>
          <span className="text-xs text-muted-foreground">Note viewers only · Before/after</span>
        </div>
        {!report.imageVersions || report.imageVersions.status === "unavailable"
          ? <p role="status" className="py-2 text-sm text-muted-foreground">Note image reporting is unavailable. Refresh to retry.</p>
          : <>
            {report.imageVersions.warnings.map((warning) => <p key={warning} role="status" className="text-xs text-muted-foreground">{warning}</p>)}
            <JourneyVersionComparison cohorts={report.imageVersions.rows} rowLabels={report.imageVersions.labels} rowHeading="Note image"
              allUsersOnly showInstallPaid showRefundRate showRunDuration runRows={runSource?.imageVersions?.rows} />
          </>}
      </section>
    </DashboardCard>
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
