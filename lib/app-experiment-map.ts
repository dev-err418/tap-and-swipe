import { VERSY_VERSO_ALLOCATION, VERSY_VERSO_EXPERIMENT, VERSY_VERSO_ROUTES } from "./versy-onboarding-routes";
import { JOURNAL_PRACTICE_ID } from "./journal-practice-analytics";
import { GLOW_ONBOARDING_ID } from "./glow-onboarding-experience";
import { GLOW_FRANCE_YEARLY_PRICES, GLOW_YEARLY_PRICE_EXPERIMENT } from "./native-paywall-allocation";
import { POKY_OFFER_VARIANTS } from "./poky-onboarding-offer";

export type ExperimentMapBranch = { id: string; label: string; percent: number };
export type ExperimentMapTest = {
  id: string;
  label: string;
  scope: string;
  tone: "blue" | "orange";
  branches: ExperimentMapBranch[];
  planned?: boolean;
};
export type AppExperimentMapDefinition = {
  tests: ExperimentMapTest[];
  notes: string[];
  combinations?: ExperimentMapBranch[];
};

/**
 * Configuration snapshot, not observed traffic or a remote app configuration.
 * Verified 2026-10-11 against Glow's OnboardingExperiment/GlowProductID,
 * Poky's independent onboarding intro, plan screen, and paywall routing.
 * Update this alongside app/campaign allocation changes.
 * Historical result cards are deliberately not the source of active tests.
 */
export function appExperimentMap(appId: string): AppExperimentMapDefinition | null {
  if (appId === "glow") {
    return {
      tests: [
        {
          id: GLOW_ONBOARDING_ID, label: "IAM onboarding", scope: "IAM for new installations", tone: "blue",
          branches: [
            { id: "iam", label: "IAM", percent: 100 },
          ],
        },
        {
          id: GLOW_YEARLY_PRICE_EXPERIMENT.id, label: "Yearly price", scope: "France storefront · equal thirds · 7-day trials", tone: "orange",
          branches: GLOW_FRANCE_YEARLY_PRICES.map(({ id, price }) => ({
            id, label: price, percent: 100 / GLOW_FRANCE_YEARLY_PRICES.length,
          })),
        },
        {
          id: JOURNAL_PRACTICE_ID, label: "Journal VS Practice", scope: "Affirmations and Daily", tone: "blue",
          branches: [
            { id: "journal", label: "Journal", percent: 30 },
            { id: "practice", label: "Practice", percent: 70 },
          ],
        },
      ],
      notes: [
        "Results start September 20, 2026 at 08:00 GMT+2; earlier cohorts and proceeds are excluded.",
        "New installs use IAM. The onboarding paywall sequence is trial introduction, trial reminder, then the yearly paywall.",
        "The three yearly variants each offer a 7-day trial to eligible customers. Prices shown are for the French App Store storefront.",
      ],
    };
  }

  if (appId === "poky") {
    const plan: ExperimentMapTest = {
      id: "poky-animated-plan", label: "Plan intro", scope: "New onboarding assignments", tone: "blue",
      branches: [
        { id: "control", label: "No intro", percent: 50 },
        { id: "animated_plan", label: "Animated plan intro", percent: 50 },
      ],
    };
    const planDesign: ExperimentMapTest = {
      id: "poky-plan-design-v2-combinations", label: "Plan design", scope: "Plan B v2 for both intro routes · skips loading", tone: "blue",
      branches: [{ id: "plan_b_v2", label: "Plan B v2", percent: 100 }],
    };
    return {
      tests: [
        plan,
        planDesign,
        {
          id: "poky-trial-vs-current", label: "Onboarding offer", scope: "New installs · four equal 25% groups", tone: "orange",
          branches: POKY_OFFER_VARIANTS.map(({ key, label, percent }) => ({
            id: key, label: key === "current" ? "Current paywall flow" : key === "trial" ? "3-day trial · native" : label, percent,
          })),
        },
        {
          id: "poky-english-paywalls", label: "Native main paywalls", scope: "Current arm · 🇬🇧 English / fallback", tone: "orange",
          branches: [
            { id: "624224", label: "Onboarding · High - 1", percent: 50 },
            { id: "624761", label: "Onboarding Name - 2", percent: 50 },
          ],
        },
        {
          id: "poky-localized-paywalls", label: "Native localized paywalls", scope: "Current arm · 🇪🇸 Spanish · 🇩🇪 German · 🇫🇷 French", tone: "orange",
          branches: [{ id: "name-2", label: "Name - 2 · each language", percent: 100 }],
        },
        {
          id: "poky-native-recovery", label: "Native recovery", scope: "All non-trial users · once per install · any origin placement", tone: "orange",
          branches: [
            { id: "recovery", label: "Recovery paywall", percent: 100 },
          ],
        },
      ],
      combinations: plan.branches.flatMap((intro) => planDesign.branches.map((design) => ({
        id: `${intro.id}-${design.id}`,
        label: `${intro.label} + ${design.label}`,
        percent: intro.percent * design.percent / 100,
      }))),
      notes: [
        "Results start September 20, 2026 at 16:00 GMT+2. Everyone now uses the Warm experience.",
        "The v5 onboarding offer assigns 25% each to HP, three-day trial, seven-day current and seven-day mascot. Both seven-day presentations share the same product and price. Trial arms skip High/Name and recovery. Saved v1–v4 assignments join matching flow rows under their original allocation.",
        "Both 50/50 intro routes use Plan B v2 and skip the Creating plan screen. User journey displays the retired Plan A and original Plan B routes as historical.",
        "The updated app uses native paywalls for everyone, including former Superwall cohorts. The Superwall/native comparison is retired; historical assignments remain stored.",
        "Every non-trial user is eligible for native recovery after cancelling a main purchase, once per install. Former holdouts are included; trial paywalls skip automatic recovery. The home-screen shortcut is separate.",
      ],
    };
  }

  if (appId === "versy") {
    return {
      tests: [
        {
          id: VERSY_VERSO_EXPERIMENT, label: "Onboarding", scope: "iOS · all countries", tone: "blue",
          branches: VERSY_VERSO_ROUTES.map(({ key, label, percent }) => ({ id: key, label, percent })),
        },
        {
          id: "versy_paywall_note_v1", label: "Team note", tone: "orange",
          scope: "iOS · France 2:1 · 50/50 outside France",
          branches: [
            { id: "control", label: "Reviews → paywall", percent: 100 / 3 },
            { id: "note", label: "Reviews → note → paywall", percent: 200 / 3 },
          ],
        },
      ],
      notes: [
        `New iOS installs in every country use this split: ${VERSY_VERSO_ALLOCATION}. Incomplete Full Learn onboarding starts Verso, and the original assignment remains historical.`,
        "Daily gift (daily_gift_app_open) is a rollout for eligible returning users and is excluded from the A/B count.",
        "On Verso, Full, and Shorter in France, two-thirds see the team note after reviews and one-third skip it. The split is 50/50 outside France.",
      ],
    };
  }

  return null;
}

export function activeABTestCount(appId: string) {
  return appExperimentMap(appId)?.tests.filter((experiment) => !experiment.planned && experiment.branches.length > 1).length ?? 0;
}
