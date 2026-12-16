import { appExperimentMap, type AppExperimentMapDefinition } from "./app-experiment-map";
import { formatPaywallAllocation } from "./native-paywall-allocation";

export type ExperimentFlowNode = {
  id: string; x: number; y: number; width: number;
  label: string; detail?: string;
  tone: "blue" | "orange" | "neutral";
  kind?: "start";
  experimentId?: string;
  variantId?: string;
  /** Disjoint joint-assignment cohorts; parents sum the same leaves as their children. */
  cohortMetric?: { experiment: string; variants: string[] };
  paywallMetric?: { experiment: string; variant: string; language: string };
  /** Structural cards open the comparison at the next stage. */
  statsTarget?: { experimentId?: string; paywallExperiment?: string; language?: string };
};
export type ExperimentFlowEdge = { from: string; to: string; label?: string; conditional?: boolean };
export type ExperimentFlow = {
  width: number; height: number;
  nodes: ExperimentFlowNode[]; edges: ExperimentFlowEdge[];
  stages: { x: number; label: string }[];
  notes: string[];
};

/** Presentation order, not assignment timing: independent, sticky buckets remain independent. */
export function appExperimentFlow(appId: string, selectedLanguage?: string): ExperimentFlow | null {
  const map = appExperimentMap(appId);
  if (!map) return null;
  if (appId === "glow") return glowFlow(map);
  if (appId === "versy") return versyFlow(map);
  return pokyFlow(map, selectedLanguage);
}

function versyFlow(map: AppExperimentMapDefinition): ExperimentFlow {
  const [onboarding, note] = map.tests;
  const nodes: ExperimentFlowNode[] = [
    { id: "start", x: 36, y: 228, width: 0, label: "New install", kind: "start", tone: "blue" },
    { id: "reviews", x: 430, y: 228, width: 160, label: "Reviews", tone: "neutral" },
    { id: "verso-reviews", x: 430, y: 96, width: 160, label: "Verso reviews", tone: "neutral" },
    { id: "verso-paywall", x: 920, y: 96, width: 200, label: "Verso paywall", detail: "Yearly trial · Recovery offer", tone: "orange" },
    { id: "widget-paywall", x: 920, y: 228, width: 200, label: "Widget paywall", detail: "Yearly trial · Recovery offer", tone: "orange" },
  ];
  const edges: ExperimentFlowEdge[] = [];
  onboarding.branches.forEach((branch, index) => {
    nodes.push({ id: branch.id, x: 145, y: 110 + index * 118, width: 215,
      label: branch.label, tone: "blue", experimentId: onboarding.id, variantId: branch.id });
    edges.push({ from: "start", to: branch.id, label: formatPaywallAllocation(branch.percent) });
    edges.push({ from: branch.id, to: branch.id === "verso" ? "verso-reviews" : "reviews" });
  });
  edges.push({ from: "verso-reviews", to: "verso-paywall" });
  note.branches.forEach((branch, index) => {
    const id = `note-${branch.id}`;
    nodes.push({ id, x: 650, y: 155 + index * 146, width: 200, label: branch.id === "note" ? "Team note" : "Skip note",
      detail: "50% outside France",
      tone: "orange", experimentId: note.id, variantId: branch.id });
    edges.push({ from: "reviews", to: id, label: formatPaywallAllocation(branch.percent) });
    edges.push({ from: id, to: "widget-paywall" });
  });
  return { width: 1160, height: 425, nodes, edges,
    stages: [{ x: 145, label: "Onboarding flow" }, { x: 430, label: "Testimonials" },
      { x: 650, label: "Note test · France shown · 50% outside France" }, { x: 920, label: "Paywall" }],
    notes: map.notes };
}

function glowFlow(map: AppExperimentMapDefinition): ExperimentFlow {
  const [onboarding, prices, activity] = map.tests;
  const nodes: ExperimentFlowNode[] = [
    { id: "start", x: 36, y: 168, width: 0, label: "Onboarding", kind: "start", tone: "blue" },
    { id: "standard", x: 414, y: 168, width: 208, label: "Trial introduction → reminder", tone: "neutral" },
    { id: "home", x: 1010, y: 168, width: 140, label: "Main feature", detail: "After onboarding", tone: "neutral", statsTarget: { experimentId: activity.id } },
  ];
  const edges: ExperimentFlowEdge[] = [];
  onboarding.branches.forEach((branch, index) => {
    nodes.push({ id: branch.id, x: 140, y: 168 + index * 112, width: 160,
      label: branch.label, detail: "New installs", tone: "blue", statsTarget: { experimentId: onboarding.id } });
    edges.push({ from: "start", to: branch.id, label: `${branch.percent}%` });
    edges.push({ from: branch.id, to: "standard" });
  });
  prices.branches.forEach((branch, index) => {
    nodes.push({ id: branch.id, x: 730, y: 64 + index * 104, width: 180, label: branch.label, tone: "orange", detail: "7-day trial" });
    edges.push({ from: "standard", to: branch.id, label: formatPaywallAllocation(branch.percent) });
    edges.push({ from: branch.id, to: "home" });
  });
  activity.branches.forEach((branch, index) => {
    const id = `home-${branch.id}`;
    nodes.push({ id, x: 1260, y: 112 + index * 112, width: 168,
      label: branch.label, tone: activity.tone, experimentId: activity.id, variantId: branch.id });
    edges.push({ from: "home", to: id, label: formatPaywallAllocation(branch.percent) });
  });
  return { width: 1464, height: Math.max(...nodes.map((node) => node.y)) + 64, nodes, edges,
    stages: [{ x: 140, label: "Onboarding" }, { x: 414, label: "Trial setup" }, { x: 730, label: "Yearly price · France" }, { x: 1260, label: activity.label }],
    notes: map.notes };
}

function pokyFlow(map: AppExperimentMapDefinition, selectedLanguage?: string): ExperimentFlow {
  const [plan, planDesign, offer, english, localized, recovery] = map.tests;
  const nodes: ExperimentFlowNode[] = [
    { id: "start", x: 36, y: 330, width: 0, label: "Onboarding", kind: "start", tone: "blue" },
    { id: "language", x: 618, y: 330, width: 144, label: "Paywall language", detail: "English is the fallback", tone: "neutral",
      statsTarget: { experimentId: offer.id } },
    { id: "cancel", x: 1320, y: 368, width: 160, label: "Native purchase cancelled", detail: "Current arm only", tone: "neutral",
      statsTarget: { experimentId: recovery.id } },
  ];
  const edges: ExperimentFlowEdge[] = [];
  const [design] = planDesign.branches;
  plan.branches.forEach((intro, introIndex) => {
    const introId = `intro-${intro.id}`;
    const isAnimated = intro.id === "animated_plan";
    const childId = `plan-${isAnimated ? "animated" : "no_intro"}_${design.id}`;
    const y = introIndex === 0 ? 190 : 470;
    nodes.push({ id: introId, x: 160, y, width: 154,
      label: intro.label, tone: "blue", cohortMetric: { experiment: plan.id, variants: [intro.id] },
      statsTarget: { experimentId: plan.id } });
    edges.push({ from: "start", to: introId, label: `${intro.percent}%` });
    nodes.push({ id: childId, x: 398, y, width: 180, label: design.label, tone: "blue" });
    edges.push({ from: introId, to: childId, label: `${design.percent}%` }, { from: childId, to: "language" });
  });
  const offers = [
    ...english.branches.map((branch, index) => ({
      id: branch.id, label: index === 0 ? "🇬🇧 High - 1" : "🇬🇧 Name - 2", language: "🇬🇧 English / fallback", languageCode: "en",
      metricVariant: index === 0 ? "high" : "name", percent: branch.percent,
    })),
    ...[{ id: "es", label: "🇪🇸 Spanish" }, { id: "de", label: "🇩🇪 German" }, { id: "fr", label: "🇫🇷 French" }].map((language) => ({
      id: `name-2-${language.id}`, label: `${language.label.slice(0, 4)} Name - 2`, language: language.label, languageCode: language.id,
      metricVariant: "name", percent: localized.branches[0].percent,
    })),
  ];
  const visibleOffers = selectedLanguage
    ? offers.filter((offer) => offer.languageCode === selectedLanguage)
    : offers;
  offer.branches.forEach((branch, index) => {
    nodes.push({ id: `offer-${branch.id}`, x: 814, y: index === 0 ? 480 : 76 + (index - 1) * 130, width: 174,
      label: branch.label, tone: "orange", experimentId: offer.id, variantId: branch.id });
    edges.push({ from: "language", to: `offer-${branch.id}`, label: formatPaywallAllocation(branch.percent) });
  });
  const firstOfferY = 448 - (visibleOffers.length - 1) * 50;
  visibleOffers.forEach((offer, index) => {
    nodes.push({
      id: offer.id, x: 1054, y: firstOfferY + index * 100, width: 176, label: offer.label, detail: offer.language, tone: "orange",
      paywallMetric: {
        experiment: `poky_native_main_v1_${offer.languageCode}`,
        variant: offer.metricVariant,
        language: offer.languageCode,
      },
    });
    edges.push({ from: "offer-current", to: offer.id, label: `${offer.percent}%` }, { from: offer.id, to: "cancel", conditional: true });
  });
  recovery.branches.forEach((branch, index) => {
    nodes.push({ id: branch.id, x: 1540, y: 368 + index * 120, width: 164, label: branch.label,
      tone: "orange",
      experimentId: recovery.id, variantId: branch.id });
    edges.push({ from: "cancel", to: branch.id, label: `${branch.percent}%` });
  });
  return {
    width: 1730, height: 700, nodes, edges,
    stages: [
      { x: 160, label: "Plan intro" }, { x: 398, label: "Plan design" },
      { x: 618, label: "Audience" }, { x: 814, label: "Offer" },
      { x: 1054, label: "Current native paywalls" }, { x: 1320, label: "Current recovery trigger" }, { x: 1540, label: "Recovery" },
    ],
    notes: map.notes,
  };
}
