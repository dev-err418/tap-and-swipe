"use client";

import { mergeOfferBreakdowns, versyOfferRows, type WithOfferBreakdown } from "@/lib/versy-offer-breakdown";
import { mergeRealizedAppu, realizedAppuSuffix, type WithRealizedAppu } from "@/lib/realized-appu";

import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import ExperimentMapDetails from "./ExperimentMapDetails";
import { experimentMapDetailTarget, experimentMapPaywallGroup } from "@/lib/experiment-map-details";
import { JOURNAL_PRACTICE_ID, type JournalPracticeReport } from "@/lib/journal-practice-analytics";
import { GLOW_ONBOARDING_ID, GLOW_PAYWALL_FLOW_ID, type GlowOnboardingReport } from "@/lib/glow-onboarding-experience";
import { DashboardCard } from "@/components/analytics/DashboardCard";
import { appExperimentFlow, type ExperimentFlowEdge, type ExperimentFlowNode } from "@/lib/app-experiment-flow";
import type {
  MobileAppExperiment,
  MobileAppExperimentScoreMetric,
  MobileAppExperimentVariant,
} from "@/lib/mobile-app-analytics";
import type { NativePaywallReport, NativePaywallRow } from "@/lib/native-paywall-analytics";
import { analyzeExperiment, type ExperimentArm } from "@/lib/experiment-stats";
import { normalizedSessions, sessionsPerUserDay } from "@/lib/experiment-session-rate";
import {
  DASHBOARD_TAB_ACTIVE_CLASS,
  DASHBOARD_TAB_CLASS,
  DASHBOARD_TAB_INACTIVE_CLASS,
} from "@/components/analytics/dashboard-surface";
import { cn } from "@/lib/utils";

const TONES = {
  blue: { line: "light-dark(#a8b9eb, #405581)", ink: "light-dark(#284dae, #a9beff)", fill: "light-dark(#f5f7ff, #252e41)", border: "light-dark(#dce4f8, #354462)" },
  orange: { line: "light-dark(#ebc09c, #765236)", ink: "light-dark(#a95317, #f5bc8d)", fill: "light-dark(#fff8f1, #362b23)", border: "light-dark(#f1dfcf, #594330)" },
  neutral: { line: "light-dark(#c8cbd2, #4a4a4a)", ink: "var(--muted-foreground)", fill: "var(--analytics-subtle)", border: "var(--border)" },
};
const BEST_TONES = {
  blue: { line: "var(--analytics-blue)", ink: TONES.blue.ink, fill: "light-dark(#e5ebff, #2e3d5e)" },
  orange: { line: "var(--analytics-orange)", ink: TONES.orange.ink, fill: "light-dark(#fff0e4, #4d3627)" },
  neutral: { line: "var(--muted-foreground)", ink: "var(--foreground)", fill: "var(--analytics-control)" },
};
const LANGUAGE_LABELS: Record<string, string> = { en: "English", es: "Spanish", de: "German", fr: "French" };
const LANGUAGE_FLAGS: Record<string, string> = { en: "🇬🇧", es: "🇪🇸", de: "🇩🇪", fr: "🇫🇷" };

export default function AppExperimentMap({
  appId,
  experiments = [],
  nativePaywalls = null,
  journalPractice = null,
  onboardingExperience = null,
}: {
  appId: string;
  experiments?: MobileAppExperiment[];
  nativePaywalls?: NativePaywallReport | null;
  journalPractice?: JournalPracticeReport | null;
  onboardingExperience?: GlowOnboardingReport | null;
}) {
  const defaultLanguage = appId === "poky" ? "es" : "en";
  const [language, setLanguage] = useState(defaultLanguage);
  const [activeNodeId, setActiveNodeId] = useState<string | null>(null);
  const triggerRef = useRef<SVGGElement | null>(null);
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
  const availableLanguages = [...new Set(
    nativePaywalls?.groups.filter((group) => group.language !== "all").map((group) => group.language) ?? [],
  )].sort((a, b) => {
    if (a === b) return 0;
    if (a === defaultLanguage) return -1;
    if (b === defaultLanguage) return 1;
    return a === "en" ? -1 : b === "en" ? 1 : 0;
  });
  const selectedLanguage = availableLanguages.includes(language) ? language : availableLanguages[0];
  const flow = appExperimentFlow(appId, selectedLanguage);
  if (!flow) return null;
  const nodes = new Map(flow.nodes.map((node) => [node.id, node]));
  const activeNode = activeNodeId ? nodes.get(activeNodeId) : undefined;
  const activeTarget = activeNode ? experimentMapDetailTarget(activeNode, selectedLanguage, nativePaywalls) : null;
  const visibleExperiments = experimentsForLanguage(experiments, selectedLanguage);
  const bestVariants = currentBestVariantResults(visibleExperiments);
  const experimentAppu = currentExperimentAppu(visibleExperiments);
  const experimentUsers = currentExperimentUsers(visibleExperiments);
  const cohortMetrics = currentCohortMetrics(flow.nodes, flow.edges, visibleExperiments);
  const paywallMetrics = currentPaywallMetrics(flow.nodes, nativePaywalls, selectedLanguage);
  const candidateBestNodeIds = new Set(flow.nodes.flatMap((node) => {
    const experimentBest = node.experimentId ? bestVariants.get(node.experimentId) : null;
    const isExperimentBest = !paywallMetrics.has(node.id)
      && node.experimentId != null
      && node.variantId != null
      && node.variantId === experimentBest?.key;
    const isPaywallBest = paywallMetrics.get(node.id)?.isBest === true;
    return isExperimentBest || isPaywallBest || cohortMetrics.get(node.id)?.isBest ? [node.id] : [];
  }));
  // Glow's successive stages are independent experiments, not conditional arms.
  // A price leader remains visible even before either flow test has enough data.
  const bestPathNodeIds = appId === "glow"
    ? new Set([...candidateBestNodeIds, "start", "home"])
    : currentBestPathNodeIds(flow.nodes, flow.edges, candidateBestNodeIds);

  return (<>
    <DashboardCard
      title="Experiment map"
      action={<span className="text-xs text-muted-foreground">Configured allocation · not observed traffic</span>}
      contentClassName="pb-4 pt-1"
    >
      {availableLanguages.length > 0 ? (
        <div className="mb-3 flex flex-wrap gap-2 px-4" role="group" aria-label="Experiment map language audience">
          {availableLanguages.map((code) => (
            <button
              type="button"
              key={code}
              aria-pressed={code === selectedLanguage}
              onClick={() => { setLanguage(code); setActiveNodeId(null); }}
              className={cn(
                DASHBOARD_TAB_CLASS,
                "h-8 px-3",
                code === selectedLanguage ? DASHBOARD_TAB_ACTIVE_CLASS : DASHBOARD_TAB_INACTIVE_CLASS,
              )}
            >
              <span aria-hidden="true" className="mr-1.5">{LANGUAGE_FLAGS[code] ?? "🌐"}</span>
              {LANGUAGE_LABELS[code] ?? code.toUpperCase()}
            </button>
          ))}
        </div>
      ) : null}
      <div
        className="overflow-x-auto rounded-xl scrollbar-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        tabIndex={0}
        role="region"
        aria-label={`${appId === "glow" ? "Glow" : appId === "versy" ? "Versy" : "Poky"} onboarding experiment progression; scroll horizontally to follow the flow`}
      >
        <svg
          viewBox={`0 0 ${flow.width} ${flow.height}`}
          className="block w-full"
          style={{ minWidth: flow.width }}
          role="group"
          aria-label="Start onboarding, then follow the branches left to right. Percentage badges show the allocation at each split."
        >
          <desc>{flow.edges.map((edge) => `${nodes.get(edge.from)!.label} to ${nodes.get(edge.to)!.label}${edge.label ? `: ${edge.label}` : ""}${edge.conditional ? " only on cancel or dismissal" : ""}.`).join(" ")}</desc>
          {flow.stages.map((stage) => (
            <text key={stage.label} x={stage.x} y={20} fill="var(--muted-foreground)" fontSize={12}>{stage.label}</text>
          ))}
          {flow.edges.map((edge) => {
            const from = nodes.get(edge.from)!;
            const to = nodes.get(edge.to)!;
            const tone = TONES[to.tone];
            const isBestPath = bestPathNodeIds.has(edge.from) && bestPathNodeIds.has(edge.to);
            const pathTone = to.tone === "neutral" ? BEST_TONES[from.tone] : BEST_TONES[to.tone];
            const pathLine = isBestPath ? pathTone.line : tone.line;
            const pathInk = isBestPath ? pathTone.ink : tone.ink;
            const pathFill = isBestPath ? pathTone.fill : tone.fill;
            const startX = from.x + from.width + (from.kind === "start" ? 6 : 0);
            const curveX = startX + (to.x - startX) * 0.4;
            const badgeX = to.x - 43;
            return (
              <g key={`${edge.from}-${edge.to}`}>
                <path
                  d={`M ${startX} ${from.y} C ${curveX} ${from.y}, ${curveX} ${to.y}, ${to.x - 28} ${to.y} H ${to.x}`}
                  fill="none" stroke={pathLine} strokeWidth={isBestPath ? 3 : 1.5}
                  strokeDasharray={edge.conditional ? "4 4" : undefined}
                />
                <path d={`M ${to.x - 5} ${to.y - 3} L ${to.x} ${to.y} L ${to.x - 5} ${to.y + 3}`} fill="none" stroke={pathLine} strokeWidth={isBestPath ? 3 : 1.5} />
                {edge.label ? (
                  <g>
                    <rect x={badgeX - 23} y={to.y - 11} width={46} height={22} rx={11} fill={pathFill} stroke={pathLine} strokeWidth={isBestPath ? 1.5 : 1} />
                    <text x={badgeX} y={to.y} dy="0.35em" textAnchor="middle" fill={pathInk} fontSize={12} fontWeight={isBestPath ? 700 : undefined} className="tabular-nums">{edge.label}</text>
                  </g>
                ) : null}
              </g>
            );
          })}
          {flow.nodes.map((node) => {
            const isOnboardingExperience = node.experimentId === GLOW_ONBOARDING_ID || node.experimentId === GLOW_PAYWALL_FLOW_ID;
            const flowReport = node.experimentId === GLOW_PAYWALL_FLOW_ID ? onboardingExperience?.paywallFlow : onboardingExperience;
            const onboardingMetric = isOnboardingExperience && flowReport?.status === "ready"
              ? flowReport.rows.find((row) => row.variant === node.variantId) : undefined;
            const tone = TONES[node.tone];
            const bestTone = BEST_TONES[node.tone];
            const bestResult = node.experimentId ? bestVariants.get(node.experimentId) : null;
            const experimentMetricKey = node.experimentId && node.variantId
              ? `${node.experimentId}|${node.variantId}`
              : null;
            const experimentAppuValue = experimentMetricKey ? experimentAppu.get(experimentMetricKey) : undefined;
            const isExperimentBest = bestPathNodeIds.has(node.id)
              && !paywallMetrics.has(node.id)
              && node.experimentId != null
              && node.variantId === bestResult?.key;
            const paywallMetric = paywallMetrics.get(node.id);
            const cohortMetric = cohortMetrics.get(node.id);
            const showsPaywallMetrics = paywallMetrics.has(node.id);
            const showsExperimentAppu = experimentMetricKey != null || node.cohortMetric != null;
            const cohortSource = node.cohortMetric
              ? visibleExperiments.find((experiment) => experiment.id === node.cohortMetric!.experiment)
              : null;
            const cohortComplete = cohortSource && !cohortSource.paidUsersOnly
              && node.cohortMetric?.variants.every((key) => cohortSource.variants.some((variant) => variant.key === key));
            const isActivity = node.experimentId === JOURNAL_PRACTICE_ID;
            const activity = isActivity && journalPractice?.status === "ready"
              ? journalPractice.rows.find((row) => row.variant === node.variantId) : undefined;
            const users = isActivity ? activity?.users : isOnboardingExperience ? onboardingMetric?.users
              : cohortComplete ? cohortMetric?.users
              : showsPaywallMetrics ? paywallMetric?.users
                : experimentMetricKey ? experimentUsers.get(experimentMetricKey) : undefined;
            const label = users == null ? node.label : `${node.label} (${users.toLocaleString("en-US")})`;
            const isBest = isExperimentBest || (bestPathNodeIds.has(node.id) && (paywallMetric?.isBest === true || cohortMetric?.isBest === true));
            let cardDetail = isActivity
                ? activity?.d7.rate == null ? undefined : `D7 return ${(activity.d7.rate * 100).toFixed(1)}%`
                : isOnboardingExperience
                ? flowReport?.status === "ready" ? `APPU ${formatAppu(onboardingMetric?.arpu)}`
                  : flowReport?.status === "unavailable" ? "Stats unavailable" : node.detail
                : node.cohortMetric
                ? `APPU ${formatAppu(cohortMetric?.appu)}`
                : showsPaywallMetrics
                ? formatPaywallMetric(paywallMetric)
                : showsExperimentAppu
                  ? `APPU ${formatAppu(experimentAppuValue)}`
                : node.detail;
            const offers: WithOfferBreakdown & WithRealizedAppu = {};
            if (appId === "versy") {
              if (showsPaywallMetrics) {
                const group = experimentMapPaywallGroup(node, nativePaywalls, selectedLanguage);
                const row = group?.paywalls.find((candidate) => matchesPaywallVariant(candidate, node.paywallMetric?.variant ?? node.variantId ?? ""));
                if (row) { mergeOfferBreakdowns(offers, row); mergeRealizedAppu(offers, row); }
              } else {
                const source = cohortSource ?? visibleExperiments.find((experiment) => experiment.id === node.experimentId);
                for (const row of source?.variants ?? []) if (node.cohortMetric?.variants.includes(row.key) || row.key === node.variantId) {
                  mergeOfferBreakdowns(offers, row); mergeRealizedAppu(offers, row);
                }
              }
            }
            if (cardDetail?.startsWith("APPU ") && offers.realizedAppu) {
              const suffix = realizedAppuSuffix(offers.realizedAppu);
              cardDetail = cardDetail.includes(" · CR ") ? cardDetail.replace(" · CR ", `${suffix} · CR `) : cardDetail + suffix;
            }
            const offerTitle = offers.offerBreakdown ? versyOfferRows(offers.offerBreakdown).map((row) =>
              `${row.label}: ${row.subscriptions} paid subscriptions, ${users ? formatAppu(row.proceeds / users) : "—"} APPU`
              + (row.children.length ? ` (${row.children.map((child) => `${child.label}: ${child.subscriptions}`).join(", ")})` : ""),
            ).join(" · ") : null;
            const interactive = experimentMapDetailTarget(node, selectedLanguage) != null;
            if (node.kind === "start") {
              return (
                <g key={node.id}>
                  <circle cx={node.x} cy={node.y} r={6} fill={tone.ink} />
                  <text x={node.x} y={node.y + 28} textAnchor="middle" fill="var(--muted-foreground)" fontSize={12}>Start</text>
                  <text x={node.x} y={node.y + 44} textAnchor="middle" fill="var(--muted-foreground)" fontSize={10}>onboarding</text>
                </g>
              );
            }
            return (
              <g key={node.id}
                role={interactive ? "button" : undefined}
                tabIndex={interactive ? 0 : undefined}
                aria-label={interactive ? `${label}: view test stats` : undefined}
                aria-haspopup={interactive ? "dialog" : undefined}
                aria-expanded={interactive ? activeNodeId === node.id : undefined}
                className={interactive ? "group cursor-pointer outline-none" : undefined}
                onClick={interactive ? (event) => { triggerRef.current = event.currentTarget; setActiveNodeId(node.id); } : undefined}
                onKeyDown={interactive ? (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    triggerRef.current = event.currentTarget;
                    setActiveNodeId(node.id);
                  }
                } : undefined}
              >
                {offerTitle ? <title>{offerTitle}</title> : cohortMetric?.appu != null && <title>{`${cohortMetric.users.toLocaleString("en-US")} users · ${formatAppu(cohortMetric.proceeds)} net proceeds, including non-payers`}</title>}
                <rect
                  x={node.x} y={node.y - 26} width={node.width} height={52} rx={13}
                  fill={isBest ? bestTone.fill : tone.fill}
                  stroke={isBest ? bestTone.line : tone.border}
                  strokeWidth={isBest ? 2 : 1}
                  className={interactive ? "transition-[filter,stroke-width] duration-150 group-hover:brightness-95 group-focus-visible:[stroke:#1d4ed8] group-focus-visible:[stroke-width:3] motion-reduce:transition-none" : undefined}
                />
                <text x={node.x + 12} y={node.y + (cardDetail ? -4 : 4)} fill="var(--foreground)" fontSize={mapLabelFontSize(label, node.width)}>{label}</text>
                {cardDetail ? (
                  <text
                    x={node.x + 12} y={node.y + 14}
                    fill={showsPaywallMetrics ? TONES.orange.ink : isBest ? bestTone.ink : "var(--muted-foreground)"}
                    fontSize={cardDetail.length > (node.width - 24) / 5.5 ? Math.max(8, (node.width - 24) / (cardDetail.length * 0.52)) : 10.5}
                    fontWeight={isBest || showsPaywallMetrics || showsExperimentAppu ? 600 : undefined}
                    className={isBest || showsPaywallMetrics || showsExperimentAppu ? "tabular-nums" : undefined}
                  >
                    {cardDetail}
                  </text>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </DashboardCard>
    <Dialog open={Boolean(activeNode)} onOpenChange={(open) => { if (!open) setActiveNodeId(null); }}>
      <DialogContent ref={dialogContentRef} className="flex max-h-[88dvh] flex-col gap-0 overflow-hidden rounded-3xl bg-background p-0 sm:max-w-5xl motion-reduce:animate-none"
        onOpenAutoFocus={(event) => { event.preventDefault(); dialogContentRef.current?.focus(); }}
        onCloseAutoFocus={(event) => { event.preventDefault(); triggerRef.current?.focus(); }}>
        <DialogTitle className="sr-only">{activeNode?.label}</DialogTitle>
        <DialogDescription className="sr-only">{activeTarget?.language === "all" ? "All languages" : LANGUAGE_LABELS[activeTarget?.language ?? ""] ?? activeTarget?.language}</DialogDescription>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4 pt-10 scrollbar-none [&_.overflow-x-auto]:scrollbar-none">
          {activeNode && <ExperimentMapDetails key={`${activeNode.id}-${selectedLanguage}`} node={activeNode} language={selectedLanguage}
            experiments={visibleExperiments} nativePaywalls={nativePaywalls} journalPractice={journalPractice} onboardingExperience={onboardingExperience} />}
        </div>
      </DialogContent>
    </Dialog>
  </>);
}

/** Keep repeated downstream variants on one winning route. Neutral merge points
 * stay available so independently scored paywall/recovery stages still render.
 */
export function currentBestPathNodeIds(nodes: ExperimentFlowNode[], edges: ExperimentFlowEdge[], candidateBestNodeIds: Set<string>) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const active = new Set(nodes.filter((node) => node.kind === "start" || (!node.experimentId && !node.paywallMetric && !node.cohortMetric)).map((node) => node.id));
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const edge of edges) {
      const target = byId.get(edge.to);
      if (!target || active.has(edge.to) || !active.has(edge.from)) continue;
      if ((target.experimentId || target.paywallMetric || target.cohortMetric) && !candidateBestNodeIds.has(target.id)) continue;
      active.add(target.id);
      changed = true;
    }
    if (!changed) break;
  }
  return active;
}

/** Use all installed users in the joint cohort, never the paying-only experience
 * card or marginal plan totals. Summing proceeds and users makes each parent
 * the observed-user-weighted average of its children (not a configured 50/50 mean).
 */
export function currentCohortMetrics(nodes: ExperimentFlowNode[], edges: ExperimentFlowEdge[], experiments: MobileAppExperiment[]) {
  const metrics = new Map<string, { users: number; proceeds: number; appu: number | null; isBest: boolean }>();
  for (const node of nodes) {
    if (!node.cohortMetric) continue;
    const source = experiments.find((experiment) => experiment.id === node.cohortMetric!.experiment);
    const variants = node.cohortMetric.variants.map((key) => source?.variants.find((variant) => variant.key === key));
    const complete = variants.length > 0 && !source?.paidUsersOnly && variants.every((variant) => variant != null
      && Number.isFinite(variant.installs) && variant.installs >= 0 && Number.isFinite(variant.proceeds));
    const users = complete ? variants.reduce((sum, variant) => sum + variant!.installs, 0) : 0;
    const proceeds = complete ? variants.reduce((sum, variant) => sum + variant!.proceeds, 0) : 0;
    metrics.set(node.id, { users, proceeds, appu: users > 0 ? proceeds / users : null, isBest: false });
  }
  // Compare plan choices within their own experience branch, using the exact
  // total APPU shown on the cards rather than sessions or a different horizon.
  for (const parent of new Set(edges.map((edge) => edge.from))) {
    const siblings = edges.filter((edge) => edge.from === parent && metrics.has(edge.to)).map((edge) => metrics.get(edge.to)!);
    if (siblings.length < 2 || siblings.some((metric) => metric.appu == null)) continue;
    const maximum = Math.max(...siblings.map((metric) => metric.appu!));
    const leaders = siblings.filter((metric) => metric.appu === maximum);
    if (leaders.length === 1) leaders[0].isBest = true;
  }
  return metrics;
}

export function currentPaywallMetrics(
  nodes: ExperimentFlowNode[],
  report: NativePaywallReport | null,
  selectedLanguage?: string,
) {
  const metrics = new Map<string, { users: number | null; appu: number | null; conversionRate: number | null; isBest: boolean }>();
  for (const node of nodes) {
    const target = experimentMapDetailTarget(node, selectedLanguage, report);
    const variant = node.paywallMetric?.variant ?? node.variantId;
    if (target?.kind !== "paywalls" || !variant) continue;
    const isSelectedAudience = !selectedLanguage || target.language === selectedLanguage;
    const group = isSelectedAudience ? experimentMapPaywallGroup(node, report, selectedLanguage) : null;
    const row = group?.paywalls.find((candidate) => matchesPaywallVariant(candidate, variant));
    const appu = row && row.users > 0 ? row.proceeds / row.users : null;
    const enoughRecoveryUsers = group?.outcomeScope !== "recovery_flow"
      || group.paywalls.every((candidate) => candidate.users >= 50);
    const ranked = enoughRecoveryUsers ? group?.paywalls.flatMap((candidate) => candidate.users > 0
      ? [{ id: candidate.id, appu: candidate.proceeds / candidate.users }]
      : []) ?? [] : [];
    const maximum = ranked.length > 1 ? Math.max(...ranked.map((candidate) => candidate.appu)) : null;
    const leaders = maximum == null ? [] : ranked.filter((candidate) => candidate.appu === maximum);
    metrics.set(node.id, {
      users: row?.users ?? null,
      appu,
      conversionRate: row && (group?.outcomeScope ? row.users : row.views) > 0
        ? row.conversions / (group?.outcomeScope ? row.users : row.views) : null,
      isBest: row != null && leaders.length === 1 && leaders[0].id === row.id,
    });
  }
  return metrics;
}

function matchesPaywallVariant(row: NativePaywallRow, variant: string) {
  return row.paywall === variant || row.id === variant || row.id.startsWith(`${variant}|`);
}

function formatAppu(value: number | null | undefined) {
  return value == null ? "—" : new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatConversionRate(value: number | null | undefined) {
  return value == null ? "—" : `${(value * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
}

function formatPaywallMetric(metric: { appu: number | null; conversionRate: number | null } | null | undefined) {
  return `APPU ${formatAppu(metric?.appu)} · CR ${formatConversionRate(metric?.conversionRate)}`;
}

export function currentBestVariants(experiments: MobileAppExperiment[]) {
  return new Map([...currentBestVariantResults(experiments)].map(([id, result]) => [id, result.key]));
}

function currentExperimentAppu(experiments: MobileAppExperiment[]) {
  const values = new Map<string, number>();
  for (const experiment of experiments) for (const variant of experiment.variants) {
    const users = variant.users > 0 ? variant.users : variant.installs;
    if (users > 0 && Number.isFinite(variant.proceeds)) values.set(`${experiment.id}|${variant.key}`, variant.proceeds / users);
  }
  return values;
}

function currentExperimentUsers(experiments: MobileAppExperiment[]) {
  const users = new Map<string, number>();
  for (const experiment of experiments) for (const variant of experiment.variants) {
    users.set(`${experiment.id}|${variant.key}`, variant.users > 0 ? variant.users : variant.installs);
  }
  return users;
}

function mapLabelFontSize(label: string, width: number) {
  return Math.min(13, Math.max(10, (width - 24) / (Array.from(label).length * 0.56)));
}

function experimentsForLanguage(experiments: MobileAppExperiment[], language: string | undefined) {
  if (!language) return experiments;
  return experiments.map((experiment) => ({
    ...experiment,
    variants: experiment.languageVariants?.[language] ?? [],
  }));
}

export function currentBestVariantResults(experiments: MobileAppExperiment[]) {
  const best = new Map<string, { key: string; confidence: number | null; lift: number | null }>();
  for (const experiment of experiments) {
    const metrics = [...new Set([...(experiment.scoreMetrics ?? ["appu"]), "appu" as const])];
    const scored = metrics.flatMap((metric) => {
      const ranked = experiment.variants.map((variant) => ({
        key: variant.key,
        value: scoreValue(variant, metric, experiment.sessionDays),
      }));
      if (ranked.length < 2 || ranked.some((row) => row.value == null)) return [];
      const ordered = [...ranked].sort((a, b) => b.value! - a.value!);
      return ordered[0].value === ordered[1].value ? [] : [{ metric, ordered }];
    })[0];
    if (!scored) continue;
    const { metric, ordered } = scored;
    const analysis = analyzeExperiment(scoreArms(experiment, metric), metric === "download_paid" ? "conversion_rate" : "revenue_per_visitor", metric);
    const winner = analysis.variants.find((variant) => variant.key === ordered[0].key);
    const runnerUp = ordered[1].value!;
    best.set(experiment.id, {
      key: ordered[0].key,
      confidence: winner?.chanceToWin ?? null,
      lift: runnerUp > 0 ? ordered[0].value! / runnerUp - 1 : null,
    });
  }
  return best;
}

function scoreArms(experiment: MobileAppExperiment, metric: MobileAppExperimentScoreMetric): ExperimentArm[] {
  return experiment.variants.map((variant) => ({
    key: variant.key,
    label: variant.label,
    exposures: scoreExposure(variant, metric),
    conversions: metric === "sessions_per_day" ? Math.min(variant.users, variant.sessions) : variant.paid,
    revenue: scoreRevenue(variant, metric, experiment.sessionDays),
  }));
}

function scoreExposure(variant: MobileAppExperimentVariant, metric: MobileAppExperimentScoreMetric) {
  if (metric === "sessions_per_day") return variant.users;
  if (metric === "appu_d7") return variant.installsD7;
  if (metric === "appu_d14") return variant.installsD14;
  if (metric === "appu_d30") return variant.installsD30;
  return variant.installs;
}

function scoreRevenue(variant: MobileAppExperimentVariant, metric: MobileAppExperimentScoreMetric, sessionDays = 1) {
  if (metric === "sessions_per_day") return normalizedSessions(variant, sessionDays);
  if (metric === "download_paid") return 0;
  if (metric === "appu_d7") return variant.proceedsD7;
  if (metric === "appu_d14") return variant.proceedsD14;
  if (metric === "appu_d30") return variant.proceedsD30;
  return variant.proceeds;
}

function scoreValue(
  variant: MobileAppExperimentVariant,
  metric: MobileAppExperimentScoreMetric,
  sessionDays = 1,
) {
  if (metric === "sessions_per_day") return variant.users > 0 ? sessionsPerUserDay(variant, sessionDays) : null;
  if (metric === "download_paid") return ratioOrNull(variant.paid, variant.installs);
  if (metric === "appu_d7") return ratioOrNull(variant.proceedsD7, variant.installsD7);
  if (metric === "appu_d14") return ratioOrNull(variant.proceedsD14, variant.installsD14);
  if (metric === "appu_d30") return ratioOrNull(variant.proceedsD30, variant.installsD30);
  return ratioOrNull(variant.proceeds, variant.installs);
}

function ratioOrNull(part: number, total: number) {
  return total > 0 && Number.isFinite(part) && Number.isFinite(total) ? part / total : null;
}
