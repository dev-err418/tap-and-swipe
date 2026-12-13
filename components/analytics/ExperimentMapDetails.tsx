import { GLOW_ONBOARDING_ID, GLOW_PAYWALL_FLOW_ID, type GlowOnboardingReport } from "@/lib/glow-onboarding-experience";
import JournalPracticePanel from "./JournalPracticePanel";
import type { JournalPracticeReport } from "@/lib/journal-practice-analytics";
import GlowPaywallFlowPanel from "./GlowPaywallFlowPanel";
import GlowOnboardingExperiencePanel from "./GlowOnboardingExperiencePanel";
import type { ExperimentFlowNode } from "@/lib/app-experiment-flow";
import type { MobileAppExperiment } from "@/lib/mobile-app-analytics";
import type { NativePaywallReport } from "@/lib/native-paywall-analytics";
import { experimentMapDetailTarget, experimentMapPaywallGroup } from "@/lib/experiment-map-details";
import AppExperimentCard from "./AppExperimentCard";
import { NativePaywallResultsTable } from "./NativePaywallsPanel";

export default function ExperimentMapDetails({ node, language, experiments, nativePaywalls, journalPractice = null, onboardingExperience = null }: {
  node: ExperimentFlowNode; language?: string; experiments: MobileAppExperiment[];
  journalPractice?: JournalPracticeReport | null;
  nativePaywalls: NativePaywallReport | null; onboardingExperience?: GlowOnboardingReport | null;
}) {
  const target = experimentMapDetailTarget(node, language, nativePaywalls);
  if (target?.kind === "journal") return <JournalPracticePanel report={journalPractice} />;
  if (target?.experimentId === GLOW_PAYWALL_FLOW_ID) return <GlowPaywallFlowPanel report={onboardingExperience?.paywallFlow ?? null} />;
  if (target?.experimentId === GLOW_ONBOARDING_ID) return <GlowOnboardingExperiencePanel report={onboardingExperience} />;
  if (target?.kind === "paywalls") {
    const group = experimentMapPaywallGroup(node, nativePaywalls, language);
    if (!group) return <Empty>{!nativePaywalls || nativePaywalls.status === "unavailable"
      ? "Paywall stats are unavailable. Refresh to retry." : "No results for this test and language yet."}</Empty>;
    return <NativePaywallResultsTable title={group.name} rows={group.paywalls} experiment={group.experiment} language={group.language} flow={Boolean(group.outcomeScope)} />;
  }
  const experiment = experiments.find((experiment) => experiment.id === target?.experimentId);
  if (!experiment?.variants.length) return <Empty>No results for this test and language yet.</Empty>;
  // Joint branches display total APPU on the map, so their opened comparison does too.
  const comparison: MobileAppExperiment = node.cohortMetric
    ? { ...experiment, scoreMetrics: ["appu", "download_paid"] } : experiment;
  return <AppExperimentCard experiment={comparison} />;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p role="status" className="rounded-2xl bg-card p-8 text-center text-sm text-muted-foreground">{children}</p>;
}
