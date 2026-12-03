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

export default function VersyPaywallNotePanel({ report, country = "all", platform = "ios" }: {
  report: VersyNoteReport; country?: string; platform?: VersyAnalyticsPlatform;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const previewTrigger = useRef<HTMLButtonElement | null>(null);
  const openPreview = (key: string, trigger: HTMLButtonElement) => {
    previewTrigger.current = trigger;
    setPreview(key);
  };
  const withNote = preview === "note" || !!preview?.endsWith("_note");
  const retired = platform === "ios" && country === "FR";
  const historicalRows = retired ? report.flows.rows.filter((row) => row.version.endsWith("_note")).map((row) => row.version) : undefined;
  const scrollRows = platform === "ios" ? report.flows.rows.filter(({ version }) => isVersyScrollRoute(version)).map(({ version }) => version) : [];
  return <Dialog open={preview !== null} onOpenChange={(open) => { if (!open) setPreview(null); }}>
    <DashboardCard title="Paywall flows · note variants" contentClassName="pt-0"
      action={<span className="text-xs text-muted-foreground"
        title="These results compare observed proceeds across flows and include historical users.">
        {(retired || scrollRows.length > 0) && "Hatched rows are retired · "}{experimentCohortLabel("versy")}
      </span>}>
      <JourneyVersionComparison cohorts={report.flows.rows} rowLabels={report.flows.labels} rowHeading="Flow"
        allUsersOnly showAppuComparison showArpuGraph showInstallPaid showRefundRate onRowClick={openPreview}
        historicalRows={historicalRows} hatchedRows={scrollRows} />
    </DashboardCard>
    <DashboardCard id={platform === "ios" ? "versy-team-note-test" : undefined} title="Team note A/B test" contentClassName="pt-0"
      action={retired && <span className="text-xs text-muted-foreground">Retired in France in iOS 1.3.8 · Historical results</span>}>
      <JourneyVersionComparison cohorts={report.overall.rows} rowLabels={report.overall.labels} rowHeading="Note treatment"
        allUsersOnly showAppuComparison showArpuGraph showInstallPaid showRefundRate onRowClick={openPreview} historicalRows={retired ? "all" : undefined} />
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
              allUsersOnly showInstallPaid showRefundRate historicalRows={retired ? "all" : undefined} />
          </>}
      </section>
    </DashboardCard>
    <DialogContent className="max-h-[95dvh] overflow-auto sm:max-w-3xl"
      onCloseAutoFocus={(event) => { event.preventDefault(); previewTrigger.current?.focus(); }}>
      <DialogHeader><DialogTitle>{withNote ? "Reviews → note → paywall" : "Reviews → paywall"}</DialogTitle>
        <DialogDescription>{retired
          ? "Historical France iOS preview. Both arms showed reviews before the assigned Widget or Bible Scroll paywall flow. Starting with iOS 1.3.8, France skips the team note."
          : "Both variants show reviews before the assigned Widget or Bible Scroll paywall flow. The note arm also shows the team note."} Screens shown in English.</DialogDescription>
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
