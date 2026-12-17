# Versy experiments

Start at [Versy Product pulse](https://analytics.versyapp.com/) as the analytics owner. A run is one experiment on one platform. Expand a row to see a one-sentence hypothesis, allocation and observed outcomes. Each platform run has one current state. In progress now summarizes all unfinished runs. Ready for dev includes everyone still waiting to start development, regardless of date. Launched and Analyzed show runs currently in that state that entered it during the period. Charts group the matching entries by date within the period. Click a card to see its runs. Weeks start Monday in Paris. The default shows the current partial week and three preceding weeks.

## 1. Design

Agents create experiments in [the register](../content/versy/experiments.json). Product pulse is read-only. An agent can also import a design with `npm run lab -- --add path/to/draft.json` from the Tap & Swipe checkout.

The example below is illustrative. Include only the platforms that will participate. Use a unique versioned ID, a short event field, stable lowercase variant codes, positive integer percentages totaling 100, a one-sentence hypothesis and the first visible treatment. Name the change, primary outcome and time window in the hypothesis. Keep the exposure trigger in the separate `exposure` field. Record primary metric, guardrails, target sample or stopping rule and intended review date in the Versy strategy log before shipping. Keep simultaneous tests independent. If one test changes eligibility for another, review by upstream arm and avoid drawing causal conclusions from a selected subset.

```json
{
  "id": "versy_practice_tip_v1",
  "title": "Practice tip",
  "hypothesis": "Showing a tip at plan completion increases active days in the following week.",
  "goal": "Retention",
  "decisionType": "exploratory",
  "exposure": "First completed plan day, before the tip appears",
  "field": "practice_tip",
  "variants": { "control": 50, "tip": 50 },
  "ios": { "name": "practiceTip", "designed": "2026-12-16" },
  "android": { "name": "PracticeTip", "designed": "2026-12-16" }
}
```

Use valid non-keyword Swift and Kotlin identifiers for names. The first variant is the debug default unless iOS specifies a fallback. Adding a design never enables enrollment. Dates are Paris calendar dates. Add **ready** to each participating platform when its specification is complete, **developmentStarted** when implementation begins, **launched** only after production exposure is verified, **review** for the planned analysis date, and **analyzed** with a **decision** after reviewing the data. A review date moves the experiment to *To analyze* when due. Lifecycle edits only affect reporting. To stop enrollment change app eligibility explicitly and keep existing records readable.

## 2. Freeze the plan before development

Set `goal` for the outcome and `decisionType` for the intervention. Both fields apply to the entire experiment.

| Decision type | Family confidence | Adjusted p | Typical changes |
| --- | ---: | ---: | --- |
| `exploratory` | 90% | < 0.10 | Reversible changes to onboarding length, bottom tabs or widget guidance |
| `pricing` | 95% | < 0.05 | Price points, discounts or recovery prices |
| `monetization` | 95% | < 0.05 | Paywall access or design, plan options, trial reminders or a purchase prompt |

When a change includes a pricing or monetization decision, use 95%. The primary outcome alone cannot determine this. Full / Verso / Shorter uses D8 APPU with 90% confidence. Soft / Hard paywall uses D8 APPU with 95%.

Each platform has its own `plan`. Drafts may omit the plan. To mark a platform ready, add the plan to its rollout alongside `name`, `designed` and `ready`. An illustrative retention plan follows.

```json
{
  "control": "control",
  "baseline": 2.4,
  "variance": 3.2,
  "relativeMde": 0.175,
  "plannedOn": "2026-12-16",
  "source": "Illustrative first-week active days only. Replace with matching historical cohort and dates."
}
```

- **APPU** optimizes net store proceeds per assigned user through D8, including non-payers. Set `baseline` to the historical D8 mean in USD and `variance` to the sample variance of D8 net totals per user in USD squared. Record both from the same mature population. Count direct payments and successful trial conversions, subtract refunds and give free trial starts zero value. Every participant needs 192 hours from exposure. The first 24 hours of direct starts and trials are diagnostics. Conversions after D8 fall outside this endpoint.
- **Retention** optimizes mean active days per user in the first 168 hours from exposure. Count one day for each of the seven consecutive 24-hour intervals with a recorded `session_start`. Deduplicate identical timestamps. Exclude events before exposure and at or after hour 168. Include zero-session users. Set `baseline` to the mature historical average (0–7) and `variance` to the per-user sample variance in days squared. Confirm session telemetry for every arm.
- **Widget opt-in** optimizes the fraction with an actual widget detected by D7 among initially widget-free users. Verify the app persists `widgetInstalledAt` on this test's assignment. Currently iOS only. Use a baseline fraction between zero and one and omit variance.

Set `plan.relativeMde` to the **relative** lift for the goal. Use 0.35 for APPU, 0.175 for retention and 0.25 for widget opt-in. A baseline of 2.4 active days with a 17.5% relative lift means detecting 2.82 days. Cite cohort, sample size and dates in `source`. Use pre-experiment data with the same eligibility, platform and horizon. Run `npm run lab` to inspect per-arm targets before implementation. Check the target against realistic traffic and discuss infeasible designs before launch. Use the registered two-sided family confidence for sample planning and significance, with 80% power per control comparison. The calculator uses the actual allocation, Bonferroni correction across planned comparisons, and a 50-user floor per arm. Keep control, variants, goal, decision type and plan fixed when ready. The CLI checks the committed register. A changed design needs a new version.

### Supporting retention metrics

Only active days drive the retention test. Read the other measures as context. They use the same assignment and fixed cohort rules, with separate follow-up windows. Show a dash for an empty denominator.

| Measure | Calculation |
| --- | --- |
| D1 return | Share with a session start in hours [24, 48) among users with 48 hours of follow-up |
| D7 return | Share with a session start in hours [168, 192) among users with 192 hours of follow-up |
| Sessions per day | Session starts during hours [0, 168) divided by seven times the number of users with a complete week |
| Reading days | Mean number of first-week intervals with a schema-1 `versy_reading_day` event among users with a complete tracked week |

The first full tracking day for reading was 13 Dec 2026 UTC. Limit reading days to exposures from that date on iOS 1.4.3+ or Android 2.0.0+. The event is a reading signal. The apps detect it differently, so compare within each platform. Retain zeroes in the supported cohort and report its size. A later D7 return or reading count cannot delay or override the primary test.

### Traffic and duration

Prefer two equal arms when possible. Estimate how many people actually reach the measured screen each day on that platform. Divide each arm's target by its expected daily assignments, round up and use the slowest arm. Add seven days for retention or widget opt-in and eight for APPU. For example, the iOS two-price test needs 3,459 participants per arm. At 330 per arm per day that takes about 11 days of enrollment and 8 days of follow-up.

For active runs, the time left uses rolling first exposures per arm from the past seven days, or the available history after the first 24 hours. Count enrolled users toward the forecast even while their outcomes mature. Once an arm is fully enrolled, use its actual exposure ages to estimate when enough users finish follow-up. The progress ring credits only mature participants up to each arm's quota. The date is an estimate assuming recent rates continue. No fixed 28-day deadline applies. Changing traffic moves the forecast while the sample target stays fixed.

Read `dailyExposures`, `trafficDays`, `estimatedDaysRemaining` and `estimatedCompletionAt` in the report's per-run progress. Time left is unavailable for stale data, insufficient history, missing variants, a severe allocation mismatch or stalled enrollment in an underfilled arm. Archived runs have no forecast. Zero indicates the sample and minimum wait are complete. Check the separate significance hold before interpreting any effect.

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

- A ring counts eligible users up to each arm's own target. Excess traffic cannot fill another arm. APPU and widget opt-in show a clock during the first seven days. Retention has no clock and credits users only after their first 168 hours. Investigate unexpected splits, sparse conversions, incomplete money and stale snapshots before interpreting results.
- For prospective release tests, the primary sample is the first planned number per arm in exposure order. Check one fixed sample. Compare widget opt-in rates by two-sided pooled z-test. Use Welch’s t-test for active days and D8 APPU. Report retention differences in days per user. Report effect size, adjusted p-value and guardrails. A full ring alone never selects a winner. Do not retry until significant.
- Existing runs migrated on December 16 have **retrospective** planning estimates. The open runs use the revised goal targets and confidence by intervention. The two previously archived pricing runs retain their original 10% estimate. Estimates chosen after launch cannot establish a prospective result even when a threshold is crossed. The D8 reference pools the earlier annual price arms on each platform. The Android reference has few payers. Treat legacy comparisons as exploratory and keep previous decisions intact.
- For overlap checks, use the owner API with `source=combinations` separately per platform. The dashboard shows individual tests only. The cohort starts at Welcome in the current Full, Verso and Shorter experiment. Count joint assignments through 24 hours, allowing annual pricing setup up to one minute before Welcome. Missing exposure never implies control. Examine route × treatment and downstream pairs. Interaction estimates compare the D8 difference between variants across the other test's arms. Each contrast needs four populated cells with at least 50 mature users and 10 payers each. Correct across the platform's pair contrasts. A pair uses 90% only if both tests are exploratory. Use 95% whenever either test changes pricing or monetization. This is exploratory because upstream changes can select who reaches later tests. Confirm any candidate in a planned factorial test with a shared eligibility point and an interaction-specific power calculation.
- For scheduled reviews add the checkpoint to `content/versy/analytics-checks.json`. Update the Versy strategy log with the plan and the evidence. Deploy Tap & Swipe and release each app separately. A local change does not establish a production launch.

## Private dashboard

The production entry point is https://analytics.versyapp.com/. Deploy the analytics gateway with `wrangler deploy --config cloudflare/versy-pulse/wrangler.jsonc`. It serves Product pulse, Meta ads, [Content studio](https://analytics.versyapp.com/content) and [Reel radar](https://analytics.versyapp.com/reel-radar). Deploy the private content service before binding it. The auth-only configuration omits both content pages and their API. See [the agent workflow](versy-content.md).

The sole owner signs in with a discoverable, user-verified passkey scoped to analytics.versyapp.com. The gateway stores a public key and signature counter in the isolated versy-pulse-auth D1 database. Apply cloudflare/versy-pulse/auth.sql for a fresh database. To enroll on a fresh instance, open /passkey/setup on the owner’s Mac. Verify the displayed browser ID directly on that Mac. Grant just that browser a short expiry in pairing slot 1 through the Cloudflare administrator account. The same browser must have the secret host cookie. Registration consumes the grant and cannot replace an existing key. Sign in once to verify the credential and origin. The gateway rejects Discord routes and previous sessions. There is no password or fallback login. Loss of all synced copies requires an administrator to verify ownership and re-enroll the owner.

Keep `PULSE_KEY` in Worker secrets. Its SHA-256 digest lives in lib/versy-pulse-auth.ts. `PULSE_SIGNING_KEY` is the base64url-encoded HMAC-SHA256 of the public origin under the shared service session secret. Only the derived key goes to the gateway. `PULSE_OWNER` is the existing origin owner ID. Rotate these settings in coordination with the origin. Keep secrets out of Git and command arguments. Unrelated Tap & Swipe sign-ins are independent.

Trial start and initial conversion use distinct users starting a trial or making an upfront purchase in the first 24 hours, divided by participants with that full window. Paid rate counts D8 payers among people with eight days of follow-up. Refund rate counts payers with a refund among unique payers since assignment through the snapshot. No denominator means no rate. Rank raw outcomes within an experiment, lower for refunds and higher otherwise. Bold values and the normal curves around differences from control are descriptive only. A preview needs valid data, 20 eligible users and 10 outcomes per arm, plus 10 non-converters for widget tests. Only the planned analysis controls significance.
