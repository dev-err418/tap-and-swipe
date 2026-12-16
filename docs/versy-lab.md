# Versy experiments

Start at [/analytics](/analytics) as the analytics owner. A run is one experiment on one platform. Expand a row to see the hypothesis, first eligible exposure, allocation and observed outcomes. Each platform run has one current state. In progress now summarizes all unfinished runs. Ready for dev includes everyone still waiting to start development, regardless of date. Launched and Analyzed show runs currently in that state that entered it during the period. Charts group the matching entries by date within the period. Click a card to see its runs. Weeks start Monday in Paris. The default shows the current partial week and three preceding weeks.

## 1. Design

Agents create experiments in [the register](../content/versy/experiments.json). Product pulse is read-only. An agent can also import a design with `npm run lab -- --add path/to/draft.json` from the Tap & Swipe checkout.

The example below is illustrative. Include only the platforms that will participate. Use a unique versioned ID, a short event field, stable lowercase variant codes, positive integer percentages totaling 100, a measurable hypothesis and the first visible treatment. Record primary metric, guardrails, target sample or stopping rule and intended review date in the Versy strategy log before shipping. Keep simultaneous tests independent. If one test changes eligibility for another, review by upstream arm and avoid drawing causal conclusions from a selected subset.

```json
{
  "id": "versy_practice_tip_v1",
  "title": "Practice tip",
  "hypothesis": "Showing a tip at plan completion increases next-day retention.",
  "goal": "Retention",
  "exposure": "First completed plan day, before the tip appears",
  "field": "practice_tip",
  "variants": { "control": 50, "tip": 50 },
  "ios": { "name": "practiceTip", "designed": "2026-12-16" },
  "android": { "name": "PracticeTip", "designed": "2026-12-16" }
}
```

Use valid non-keyword Swift and Kotlin identifiers for names. The first variant is the debug default unless iOS specifies a fallback. Adding a design never enables enrollment. Dates are Paris calendar dates. Add **ready** to each participating platform when its specification is complete, **developmentStarted** when implementation begins, **launched** only after production exposure is verified, **review** for the planned analysis date, and **analyzed** with a **decision** after reviewing the data. A review date moves the experiment to *To analyze* when due. Lifecycle edits only affect reporting. To stop enrollment change app eligibility explicitly and keep existing records readable.

## 2. Freeze the plan before development

Each experiment has one `goal`. Each platform has its own `plan`. Drafts may omit the plan. To mark a platform ready, add the plan to its rollout alongside `name`, `designed` and `ready`. An illustrative retention plan follows.

```json
{
  "control": "control",
  "baseline": 0.22,
  "relativeMde": 0.10,
  "plannedOn": "2026-12-16",
  "source": "Illustrative D1 reference only. Replace with matching historical cohort and dates."
}
```

- **APPU** optimizes net store proceeds per assigned user through D8, including non-payers. Set `baseline` to the historical D8 mean in USD and `variance` to the sample variance of D8 net totals per user in USD squared. Record both from the same mature population. Count direct payments and successful trial conversions, subtract refunds and give free trial starts zero value. Every participant needs 192 hours from exposure. The first 24 hours of direct starts and trials are diagnostics. Conversions after D8 fall outside this endpoint.
- **Retention** optimizes the fraction of all assigned users starting a session between 24 hours inclusive and 48 hours exclusive after exposure. Count only complete 48-hour windows. Confirm session telemetry for every arm.
- **Widget opt-in** optimizes the fraction with an actual widget detected by D7 among initially widget-free users. Verify the app persists `widgetInstalledAt` on this test's assignment. Currently iOS only. For both rate goals, use a baseline fraction between zero and one and omit variance.

Choose the smallest worthwhile **relative** lift per test. For a 20% baseline, 0.10 means detecting 22%. Cite cohort, sample size and dates in `source`. Use pre-experiment data with the same eligibility, platform and horizon. Run `npm run lab` to inspect per-arm targets before implementation. Check the target against realistic traffic and discuss infeasible designs before launch. The fixed plan uses two-sided 95% family confidence and 80% power per control comparison. The calculator uses the actual allocation, Bonferroni correction across planned comparisons, and a 50-user floor per arm. Keep control, variants, goal and plan fixed when ready. The CLI checks the committed register. A changed design needs a new version.

## 3. Generate and wire both apps

From Tap & Swipe, use the commands below. Defaults point to the sibling checkouts under ../apps. Override VERSY_IOS_DIR with the bible-app checkout and VERSY_ANDROID_DIR with the versy-glow-android checkout when needed.

```sh
npm run lab -- --write
npm run lab
node --import tsx --test scripts/tests/versy-lab.test.ts scripts/tests/analytics-page.test.ts
```

The generator owns only the marked blocks. It checks launched definitions against the last committed register before writing. Review each diff. Never reuse a launched ID for a different intervention, change saved keys, reorder arms, or reassign a returning user. A new version needs a unique field and native name. Keep the existing definitions for older cohorts. Commit the register and generated app changes together across checkouts.

- **iOS** — In the owning flow, resolve VersyReleaseExperiment.practiceTip.preferredVariant() once and hold the result through presentation. At the first qualifying appearance call subscriptions.trackReleaseExperiment(.practiceTip, variant: choice) for both arms. Never draw inside a SwiftUI body. Preview with VERSY_PRACTICE_TIP set to tip in Debug. Debug bypasses release enrollment. VersySubscriptions republishes saved records at launch. Test VersyContentTests and VersyOnboardingJourneyTests and verify a release-style build separately.
- **Android** — In Versy only, resolve subscriptions.releaseTests.arm(VersyTest.PracticeTip). Call subscriptions.exposeExperiment(VersyTest.PracticeTip, preview) from the qualifying visibility callback for both arms. Keep draws out of recomposition. Preserve the preview and test-host checks. Run ./gradlew :core:testDebugUnitTest --tests '*VersyParityTests' :versy:assembleDebug. Confirm Glow remains unaffected.
- **Both** — Verify no exposure on an ineligible path or on preference alone. Check both bucket boundaries, a revisit, relaunch, a delayed SDK start, and an upgrade. Verify the same variant and original timestamp survive. Continue the existing purchase ledger and onboarding journey writes.

## 4. Verify Product Analytics and Tap & Swipe

Use the Versy project 27448 and select [iOS 51393](https://superwall.com/applications/51393) or [Android 58115](https://superwall.com/applications/58115). In [Product Analytics](https://superwall.com/docs/dashboard/product-analytics), use a Trends report for **versy_experiment_exposed**, filter **experiment_id** to the exact versioned ID and break down by **variant**. Count unique users. In a funnel use this as step one and the intended action as step two. Inspect the matching field, such as **practice_tip**, on a later action. Never add an analytics placement to a paywall campaign. No campaign, product creation or remote allocation is required for these native tests.

The event fires on new saved exposure in updated builds. Existing assignments are republished as attributes without replaying the event. Check sandbox separately before rollout. The durable source is the scalar JSON string at **versy_release_&lt;id&gt;**, with schema 1, environment, experiment, appVersion and assignment containing variant and enrolledAt in Unix milliseconds. Never send text, user answers or identifiers as experiment parameters. Keep SUPERWALL_VERSY_API_KEY on the server.

The owner route `GET /api/analytics/versy-lab?platform=ios` also accepts Android via `platform=android`. The default reads registered release exposures. Other values of `source` are `journey` for Full, Verso and Shorter, `proceeds` for price and team-note cohorts, and `combinations` for shared onboarding assignments. Verify timestamps and the stale flag, matching arm keys and split, no cross-platform leakage, and eligible denominators. Missing data must stay unknown. Price migrations keep their original group. Team-note results include 50/50 assignments only.

## 5. Review the result

- A ring counts eligible users up to each arm's own target. Excess traffic cannot fill another arm. The clock inside the ring marks the first seven full days after the first observed exposure. After it clears, wait for every arm's outcome window. Investigate unexpected splits, sparse conversions, incomplete money and stale snapshots before interpreting results.
- For prospective release tests, the primary sample is the first planned number per arm in exposure order. Check one fixed sample. Compare rates by two-sided pooled z-test and D8 APPU by Welch's t-test. Report effect size, adjusted p-value and guardrails. A full ring alone never selects a winner. Do not retry until significant.
- Existing runs migrated on December 16 have **retrospective** planning estimates. A 10% relative lift is a working assumption for these runs only. The D8 reference pools the earlier annual price arms on each platform. The Android reference has few payers. Treat legacy comparisons as exploratory and keep previous decisions intact.
- Check **Combinations** separately per platform. The cohort starts at Welcome in the current Full, Verso and Shorter experiment. Count joint assignments through 24 hours, allowing annual pricing setup up to one minute before Welcome. Missing exposure never implies control. Examine route × treatment and downstream pairs. Interaction estimates compare the D8 difference between variants across the other test's arms. Each contrast needs four populated cells with at least 50 mature users and 10 payers each. Correct across the platform's pair contrasts. This is exploratory because upstream changes can select who reaches later tests. Confirm any candidate in a planned factorial test with a shared eligibility point and an interaction-specific power calculation.
- For scheduled reviews add the checkpoint to `content/versy/analytics-checks.json`. Update the Versy strategy log with the plan and the evidence. Deploy Tap & Swipe and release each app separately. A local change does not establish a production launch.
