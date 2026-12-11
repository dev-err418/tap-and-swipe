/** New assignments only; saved v1 routes keep their original experiment. */
export const VERSY_ONBOARDING_EXPERIMENT = "scroll_the_bible_v2";
export const VERSY_META_ONBOARDING_EXPERIMENT = "versy_meta_ad_name_onboarding_v1";
export const VERSY_WIDGET_SCROLL_ONBOARDING_EXPERIMENT = "versy_onboarding_widget_scroll_v4";
export const VERSY_WIDGET_ONBOARDING_EXPERIMENT = "versy_onboarding_widget_v5";
export const VERSY_WIDGET_LEARN_EXPERIMENT = "versy_onboarding_widget_learn_v2";
export const VERSY_WIDGET_PREVIOUS_LEARN_EXPERIMENT = "versy_onboarding_widget_learn_v1";
export const VERSY_WIDGET_FRANCE_LEARN_EXPERIMENT = "versy_onboarding_widget_learn_fr_v1";
export const VERSY_WIDGET_LEARN_VARIANT = "bible_widget_learn";
export const VERSY_WIDGET_LEARN_ROUTES = [
  { key: "bible_widget", label: "Bible Widget · Full", shortLabel: "Full", percent: 50 },
  { key: VERSY_WIDGET_LEARN_VARIANT, label: "Bible Widget · Full · Learn", shortLabel: "Full Learn", percent: 35 },
  { key: "bible_widget_shorter", label: "Bible Widget · Shorter", shortLabel: "Shorter", percent: 15 },
] as const;
export const VERSY_WIDGET_LEARN_ALLOCATION = VERSY_WIDGET_LEARN_ROUTES
  .map(({ shortLabel, percent }) => `${percent}% ${shortLabel}`).join(" · ");
export const VERSY_VERSO_EXPERIMENT = "versy_onboarding_verso_v1";
export const VERSY_VERSO_VARIANT = "verso";
export const VERSY_VERSO_ROUTES = [
  { ...VERSY_WIDGET_LEARN_ROUTES[0], percent: 100 / 3 },
  { key: VERSY_VERSO_VARIANT, label: "Verso", shortLabel: "Verso", percent: 100 / 3 },
  { ...VERSY_WIDGET_LEARN_ROUTES[2], percent: 100 / 3 },
] as const;
export const VERSY_VERSO_ALLOCATION = VERSY_VERSO_ROUTES
  .map(({ shortLabel }) => `33⅓% ${shortLabel}`).join(" · ");
export const VERSY_WIDGET_ROUTES = [
  { key: "bible_widget", label: "Bible Widget · Full" },
  { key: "bible_widget_shorter", label: "Bible Widget · Shorter" },
] as const;
export const VERSY_ONBOARDING_REPORT = "versy-scroll-the-bible-v2";
export const VERSY_ONBOARDING_ROUTES = [
  { key: "bible_widget_shorter", label: "Bible Short", percent: 100 / 3 },
  { key: "scroll_the_bible", label: "Bible Scroll · Current", percent: 200 / 9 },
  { key: "scroll_the_bible_animations", label: "Bible Scroll · Animations", percent: 200 / 9 },
  { key: "scroll_the_bible_videos", label: "Bible Scroll · Videos", percent: 200 / 9 },
] as const;
export const VERSY_ONBOARDING_V2_VARIANTS = VERSY_ONBOARDING_ROUTES.map(({ key, label }) => ({
  key, label, attributes: { onboarding_experiment_id: VERSY_ONBOARDING_EXPERIMENT,
    onboarding_variant: key, versy_tracking_environment: "production" },
}));
export function isVersyScrollRoute(route: unknown): boolean {
  return ["scroll_the_bible", "scroll_the_bible_animations", "scroll_the_bible_videos"].includes(String(route));
}
