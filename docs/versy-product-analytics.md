# Versy product analytics in Tap & Swipe

## iOS Product Analytics rollout · Dec 12, 2026

At `/analytics?app=versy&platform=ios`, use the existing journey for screens by route and the new **Daily use & paywall upgrades** section for actions across all countries. Android keeps its existing reporting.

### How counts survive the transition

- iOS continues publishing schema-2 journey attributes and the native purchase ledger. It also registers schema-1 Product Analytics events through [Superwall's iOS SDK](https://superwall.com/docs/ios/quickstart/tracking-events). Keep the analytics placements out of paywall campaigns.
- The journey keeps the original production enrollment and first-install filters. A fresh `versy_onboarding_started` can supply a missing enrollment. The saved assignment wins conflicts. Each `versy_onboarding_step_viewed` maps to the matching route and screen. Grouping by user before counting handles revisits, retries and dual writes. If the combined query fails, the dashboard retries the attribute query. Durable attributes retain earlier journeys beyond the recent event window. Keep these writes enabled.
- Activity covers the selected period up to seven recent Paris dates, including partial days. Active counts the union of automatic sessions and home activity per user and day. Home and reading signals fire once per local device day. Reading means 30 consecutive seconds with the verse screen visible or completing a plan day. It is an engagement proxy. Saves, completed plan days, widget and notification opens and finishing onboarding require updated builds.
- Paywall users are distinct per placement and action in this window. Combine first native views with new impressions and verified native purchases with upgrade events. A sealed gift is a reach. Revealing it counts as a view. A pending purchase keeps its original placement. Trials are included in upgrades. The known trial count covers explicit free trials on updated builds. The existing Apple transaction reports remain authoritative for paid conversions, refunds and proceeds.
- The protected GET route at `/api/analytics/versy-product?platform=ios&period=week` adds `superwall` and `activation`. Each has its own status. Existing top-level fields, status, snapshot keys and per-user POST still describe PostHog. Legacy action aggregates have different definitions and no IDs for deduplication. Keep the dated history separate. Reports use independent caches. The server's Versy Superwall key needs warehouse query access and `charts:read`.

### What to look at first

1. Compare **Full**, **Shorter** and **Verso**. Check the first step where reach diverges, then inspect optional branches. A paywall impression and finishing onboarding are different events.
2. The [Superwall funnel](https://superwall.com/docs/dashboard/product-analytics) follows start → finish → reading in order within seven days, over a rolling 30-day UTC window. Recent starters have less follow-up. The retention table counts reading on the exact first and seventh UTC days after completion. It pools eligible people across cohorts and excludes incomplete days.
3. Compare the placement with the most verified upgrades to the one with the most checkout starts. Investigate `versy_checkout_result` by placement and result for pending, cancelled and failed attempts. A user's upgrade can occur after an earlier window's view.
4. In Product Analytics, break down `versy_onboarding_step_viewed` by `step` within one `route`. Filter `first_visit = false` for repeat visits. Compare reading retention by onboarding route, home layout or access state. Check widget opens, verse swipes, saves, explanations and plan completions separately. Treat these comparisons as observational.

### Rollout checks

Deploy the dashboard and release the app independently. Verify Sandbox and production separately. Compare the same install cohorts before and after the change, then reconcile an approved test purchase by placement with the native record. Production activity can be present before the new event columns populate. A missing measurement is shown as a dash.

## iOS 1.4.0 experiments

The Versy iOS analytics page and the authenticated mobile-app route report three independent experiments under the release comparisons. Home assigns 70% to Bottom tabs and 30% to Control at first Home exposure. The first onboarding paywall assigns 50% to Soft and 50% to Hard. Upgraders can enter the Home experiment. A user who already finished onboarding does not enter the onboarding paywall experiment. The splash is shared. The Soft arm can dismiss onboarding's primary paywall and recovery. Feature upgrade paywalls can be dismissed in either arm, and the feature stays locked until Premium is active.

Weekly vs Monthly assigns 50% to the current weekly product and 50% to the new upfront monthly product. The app enrolls a user once the assigned offer appears next to the annual option and StoreKit has returned both short-term products. Both arms include all post-exposure purchases when reporting revenue, including annual purchases.

The app persists each assignment and publishes it as a scalar JSON user attribute in Superwall under `versy_release_<experiment ID>`. The record keeps the original variant and exposure timestamp across updates. It tracks one session at first exposure, on a later cold launch, or after at least 30 minutes in the background. Sessions per user-day uses the first session tracked in Superwall as the start of observed time and includes inactive days after that. Engagement and transaction outcomes are capped at the first 30 days after exposure. The date picker above the comparison does not change this cohort.

For earlier Soft and Hard enrollments, the dashboard can use the existing Superwall arm and the immutable first native onboarding paywall view. The experiment record takes precedence when an updated app publishes it. Other saved assignments become visible in Superwall when those installs run the updated app. Session history from the prior app is unavailable through these attributes. The iOS User journey start badges use saved Superwall onboarding enrollment times.

The iOS page also includes a dated snapshot of results before the Superwall update. It preserves the original aggregate counts and is separate from the live cohort totals.

Net USD proceeds come from Superwall's production App Store transaction ledger. ARPU includes non-paying users. D8 ARPU counts the first eight days of proceeds among users with eight full days of follow-up. Refund rate is the share of paying users with a refund of a post-exposure charge, matched by Apple transaction ID. Reports distinguish missing data from zero and exclude conflicting assignments and test builds.

## Add Widget guide experiment

The Versy iOS analytics page and authenticated mobile-app route report `versy_widget_guide_v1`. iOS persists a 50/50 assignment at the first Add Widget sheet view when WidgetKit confirms the user has no Versy widget. The two versions are the shipped half-phone walkthrough and the continuous Lock Screen animation.

The Superwall attribute `versy_release_versy_widget_guide_v1` holds the enrollment and the first widget installation detected within seven days. The updated app republishes saved enrollments and any eligible detection already recorded on that device. D7 uses people with seven complete days of follow-up. The early installation count includes eligible detections from cohorts that are still maturing. A user must return to the app for WidgetKit detection to be reported.

## Paywall placements

Under **Soft vs Hard paywall**, **Soft paywall upgrades by placement** reports the first Apple subscription start within 30 days of each Soft assignment. The report matches the App Store transaction to the saved purchase placement. It shows trials and paid users, including trial conversions in the same subscription chain during that window. The Surface column distinguishes onboarding from in-app placements. Onboarding rows separate Full, Learn, Shorter, and recovery when the purchase context identifies them. Purchases with missing attribution appear as Unattributed.

The Paywalls tab at `/analytics?app=versy` now uses the same verified native purchase report as Poky. It shows onboarding routes and original purchase placements with conversions (including trials), paid users, net USD proceeds, APPU including non-payers, refunds and refund rate. New Welcome enrollments use `versy_onboarding_outcomes_v1`; users first observed later use `versy_returning_paywalls_v1`. Actual purchases, later renewals and refunds join through immutable `gp1_t_<Apple transaction ID>` records to Apple's integration events by original transaction ID. Debug/sandbox records are excluded. All-country native outcomes are descriptive because they include forced Mexico and saved assignments; randomized onboarding and yearly price comparisons remain in **A/B tests**. The table includes all languages and Portuguese.

A collapsed **App event history** section retains the PostHog reach/view/attempt/client-result counts for old and current builds. It does not invent historical revenue attribution. Missing backend data is reported as unavailable, not zero. Empty native results before the iOS release explain why and point to the existing A/B reports. New attribution requires release of the iOS app and deployment of the dashboard. Read-only verification on October 9 confirmed Versy's Apple integration includes purchases, renewals and refunds, and that the native loader succeeds; no production gp1 cohorts have arrived yet. A sandbox/TestFlight purchase is still required to verify the new path end to end.

The Versy app overview at `/analytics?app=versy` loads its **Data** tab's product panel from `GET /api/analytics/versy-product?period=week`. The page remains responsive while the report loads. The route is read-only and returns fixed, bounded aggregates and the 25 latest anonymized trial cancellation journeys. It does not accept SQL or a user ID from callers.

## Server setup

Set these in the Tap & Swipe server environment (Coolify for production):

| Name | Value |
| --- | --- |
| `POSTHOG_VERSY_PROJECT_ID` | `92537` |
| `POSTHOG_VERSY_REGION` | `eu` |
| `POSTHOG_VERSY_READ_KEY` | The existing PostHog **personal API key** (`phx_…`) used for Glow, with `query:read` for project 92537. Keep it server-side. A `phs_` project secret cannot read the Query API. |
| `VERSY_ANALYTICS_AGENT_TOKEN` | Optional, independent random bearer token for a trusted agent. Do not reuse the PostHog API key. |

The iOS A/B reports use `SUPERWALL_VERSY_API_KEY`. The PostHog key serves the separate product-usage and cancellation reports, Android onboarding screen history, and the historical paywall event panel.

The route also accepts the signed-in owner's Discord admin session. A bearer token is needed only for an external agent such as a private Grok tool. The server returns `401` without either credential outside development. Give the agent only this route and token, never the PostHog key. Examples after deployment:

```http
GET https://YOUR_TAP_AND_SWIPE_HOST/api/analytics/versy-product?period=week
Authorization: Bearer YOUR_VERSY_ANALYTICS_AGENT_TOKEN
```

For one exact Superwall user ID, send a JSON `POST` request to the same route. The ID stays out of URLs and proxy logs. The response contains at most 250 recent allowlisted events with safe metadata (including widget prompt source, permission and purchase results, paywall placement, and reading-session counts), full-period usage totals, latest observed access state and its timestamp, and a `truncated` flag. It does not include verse text, prayer text, names, or the raw Superwall ID. `truncated=true` limits the visible timeline; the usage totals remain complete for the selected period.

```http
POST https://YOUR_TAP_AND_SWIPE_HOST/api/analytics/versy-product
Authorization: Bearer YOUR_VERSY_ANALYTICS_AGENT_TOKEN
Content-Type: application/json

{"period":"month","userId":"SUPERWALL_USER_ID"}
```

Allowed periods: `day`, `yesterday`, `3days`, `week`, `month`, `all`. The aggregate response includes `status`, `windowStart`, `windowEnd`, `notifications`, `widgets`, `features`, `reading`, `favorites`, `screens`, `categories`, `premiumUse`, `trialComparison`, `feedback`, `cancellations` (trials), and `paidCancellations`. `status=empty` means no production events from the instrumented native app yet; `setup_required` and `unavailable` are distinct from zero use. Server query results are cached for 90 seconds, while HTTP responses are private and not cached.

## Definitions

- **Notification allow rate:** unique users with `notification_permission_resolved` result authorized, provisional, or ephemeral, divided by unique users with an allowed or denied first iOS prompt result. It is not Versy's own reminder-toggle rate.
- **Notification permission seen and Versy reminders enabled:** each user's latest `app_state_snapshot` in the period determines the observed iOS permission and app reminder setting. The app setting and OS permission can disagree. These describe users who opened Versy during the period, not every installed user.
- **Seen with widget:** unique users with `has_widget=true` in an `app_state_snapshot`, divided by users with any non-null widget check in the period. This is prevalence among checked users, not an install conversion rate.
- **Detected widget adds:** transitions from known absent to installed. The source is the most recent widget prompt within 24 hours, or unattributed. Prompt views by source are shown alongside adds, but they do not form a controlled conversion rate. iOS cannot establish which invitation caused an install.
- **Feature use:** unique users, event count, and events per active user for verse views, swipes, likes, prayer starts/messages, categories, widget prompts and opens, and notification opens. A verse view is a visible page, not proof that it was read.
- **Verse reading sessions:** a session ends when Versy leaves the home or category feed or moves to background. The averages use completed visits with at least one visible verse page and a `quote_reading_session` event. Brief visits and app terminations before an end event can be missed. Views are visible pages, not proof of reading.
- **Saved verses:** each observed user's latest `favorite_count` snapshot in the period yields the average collection size and share with at least one saved verse. This includes favorites saved before the instrumented release, unlike the `quote_liked` action count.
- **Screens:** total measured screen duration divided by unique users with a `screen_time` event for that screen. This is average tracked time per active user, not average visit duration.
- **Categories:** distinct users whose state snapshot included a category during the period. Users may appear in multiple categories.
- **Trial, paid, free, and unknown use:** the native app registers `access_phase` at the time of each action. A verified current StoreKit transaction with a free-trial offer is `trial`; a verified current transaction without a free-trial offer is `paid`; no entitlement is `free`. Superwall access without a verified transaction, older iOS versions without the necessary transaction offer property, and events before phase tracking are `unknown`. The app still records `is_premium` as access granted. Users can appear in multiple phases over time. The per-user latest observed phase and access are snapshots, not live subscription checks.
- **Early trial comparison:** production `sw_trial_start` events are mature only 96 hours after the start, allowing time for 72-hour outcomes to arrive. For each person, compare feature adoption during the first 12 hours of their latest sampled trial with a cancellation event during hours 12–72. People who cancelled in the first 12 hours are counted separately and excluded. Only trial starters sharing the same UTC start week and known product are compared if that stratum contains both outcomes. “Continued” means no cancellation was observed by hour 72, not eventual retention or conversion. This is observational and can be affected by missing native events, analytics opt-outs, and unmatched identities. The report caps trial starts at 300 and activity at 15,000 rows; if either cap is reached it returns `trialComparison.status=truncated` rather than a partial comparison. Sparse cohorts return `waiting`.
- **Subscription feedback:** an optional Settings sheet records one structured reason (`price`, `not_enough_use`, `content_fit`, `notifications`, `widget`, `technical_issue`, or `other`) only when usage analytics are enabled. `feedback` counts users by reason. It is voluntary and not a representative cancellation survey. The nearest response from seven days before through 14 days after a cancellation is linked to that user's cancellation journey when available.
- **Before cancellation:** separate lists for up to 25 recent `sw_trial_cancelled` events and 25 paid cancellations (`sw_subscription_cancelled` or `sw_intro_offer_cancelled`), each with the matching users' preceding seven days of selected production app events. The join uses the Superwall user ID used as the PostHog distinct ID. The route returns only a shortened hash to callers. The report includes the latest actions, feature counts, last observed app version, and optional user supplied reason; actions before cancellation are correlation, not proof of a cause. `cancelReason` is Superwall's subscription reason when present. A cancelled trial or paid subscription can later be reactivated, so each list describes the cancellation event rather than a permanent churn state.

The report starts at the first instrumented native release on or after 2026-09-25. Older app events in this project are excluded by event names and production property. A cancellation with no matching native events may be from an older build, an analytics opt-out, or a transaction without a usable matching ID. Superwall falls back to the original transaction ID when its original app user ID is missing; those events cannot join to a native Superwall UUID. The native app can disable product analytics in Settings; the report never backfills opted-out activity.

## Native app configuration

Set `PostHogProjectKey` (`phc_…`) and `PostHogHost` (`https://eu.i.posthog.com` or `https://us.i.posthog.com`) in `native/Versy/Info.plist`. The app deliberately sends nothing until both are set. The public project key belongs in the app; the personal query key stays on the Tap & Swipe server. Connect Superwall subscription events to the same PostHog project with the Superwall user ID as distinct ID so the pre-cancellation journeys can join. No app content or prayer text is sent. PostHog automatic screen capture, replay, surveys, crash auto-capture, lifecycle capture, and interaction capture are disabled; only the named product events are sent.

The next build uses `scroll_the_bible_v2`: Bible Short (`bible_widget_shorter`) receives 1/3, and Current Scroll (`scroll_the_bible`), Animations (`scroll_the_bible_animations`) and Videos (`scroll_the_bible_videos`) each receive 2/9, across all countries. Saved assignments retain their route and experiment ID; Full Widget gets no new assignments. The v2 A/B report, separate demo funnels, note rows, native outcomes and paywall placements distinguish all four routes. Older experiments remain historical. See the October 30 section in [native-paywall-analytics.md](native-paywall-analytics.md) for the contract.

The next build fixes the standard yearly SKU at US $49.99 and Widget access at 100% hard. All three Scroll routes share the dismissible yearly/weekly trial timeline, recovery and independent 50/50 team note. Legacy price, access and 20/80 note assignments retain their historical reporting; new fixed assignments do not enter retired A/B tests.

Onboarding recovery is a conditional branch after the primary paywall (`bible_widget_recovery_screen_seen`), shared by both widget funnels. `onboarding_recovery_reached` and existing win-back events distinguish `onboarding_purchase_cancelled` from `onboarding_paywall_dismissed` using `source`. Primary paywall reach remains the journey completion metric; recovery does not inflate primary paywall conversions. The current promotional offer still needs a new-subscriber-eligible product before shipping onboarding recovery.


## Bible Scroll onboarding experiment

The AB tests tab compares `scroll_the_bible_v1`: 10% `bible_widget`, 10% `bible_widget_shorter`, and 80% `scroll_the_bible` for new assignments; existing assignments stay stable. The previous `bible_widget_shorter_v1` comparison remains in its own historical card. The current user journey reads all 15 `scroll_bible_<step>_screen_seen` attributes through `scroll_bible_trial_screen_seen`. Its funnel includes all countries and is descriptive. New comparison cards label the final-screen rate **Paywall reached**, rather than treating widget installation as onboarding completion.

Mexico receives Bible Scroll automatically. If either the install country or the app's reported `country` identifies Mexico, that person is shown in the Mexico descriptive card and excluded from winner calculations. Missing, unknown, or conflicting country values go into a separate descriptive card. Only matching known non-Mexico countries enter the comparison. These are geographic proxies: the app does not yet persist immutable assignment geography, so later geo changes cannot be reconstructed.

Bible Scroll's onboarding paywall is `onboarding_scroll_bible`; the premium study gate is `verse_study_upgrade`. Its trial screen is dismissible and offers the assigned yearly product plus the fixed weekly product. It does not follow the widget soft/hard access assignment or recovery branch. Access and configuration comparison cards therefore include widget variants only; the yearly-price comparison still includes all assigned variants. The placement report never synthesizes a view or conversion from a reach event. The updated Scroll Bible screen records both reach and view once per presentation. Earlier builds omitted the view event, so their view/conversion counts can remain zero; historical views are not inferred.


New assignments now use 15/15/70; existing saved assignments are not redrawn and Mexico remains forced to Bible Scroll. The map shows configured allocation, not the observed mix. The experiment ID remains unchanged because the variants themselves have not changed.

Onboarding cards also show **Avg sessions / day**: unique production Superwall `session_start` events divided by observed user-days since install, capped to the reporting window and current time. This includes free and zero-session users, excludes pre-install events, and uses the same country/variant cohorts as the rest of each card. It is an all-user engagement metric, not sessions per paid subscription day. Failed or truncated session queries and cohorts with no observed time display a dash.

## Daily gift paywall

See [the daily gift contract](versy-daily-gift.md) for its separate `versy_daily_gift_v1` cohort and `daily_gift_app_open` placement, sealed-to-revealed funnel, and Apple purchase attribution. It is a nonrandomized rollout, not another onboarding A/B test.

## Yearly price v3 (next app update, October 19, 2026)

The next app build uses US $39.99 (`yearly_3999_80`) and $49.99 (`yearly_4999`),
with 50/50 fresh assignments and the same seven-day US trial. The dashboard's
price/configuration cards, map and result order now use v3 IDs and require
`yearly_price_allocation=50_50`. Existing users migrate outside this comparison;
the app preserves prior local assignment records and pending purchase contexts.
The $29.99 `yearly_4999_80` product is retired from main presentation, without
changing its App Store price or existing subscriber billing. Daily gift remains
independent. The $49.99 SKU has no recovery promotion and skips widget recovery;
the price test therefore compares these complete offer paths. Deploy this
dashboard update alongside the next iOS release; v3 has no results before enrollment.

## Historical yearly price v2 (October 10, 2026)

The active main-paywall prices are US $29.99 (`yearly_4999_80`) and $39.99
(`yearly_3999_80`), with 50/50 fresh assignments. `yearly_2999_80` was actually
$17.99 and is retired from presentation. Product suffixes are not display prices.
Price and widget configuration cards now use v2 IDs and require
`yearly_price_allocation=50_50`; migrated users are excluded. Existing $29.99/$39.99
assignments keep their product, and old $17.99 assignments move to an active price.
Historical app ledgers remain untouched. Four widget access × price combinations
replace the previous six. The $16.99 daily gift remains independent.

## Optional Bible Scroll benefits screen (next build)

`versy_scroll_benefits_v1` independently assigns new Bible Scroll journeys 50/50 at their first Welcome: `control` keeps the current flow; `benefits` inserts a benefits summary after “Make the Bible your daily habit” (`goDeeper`) and before the trial reminder (`remindPromise`). Assignment persists across back navigation and relaunches, and does not affect the yearly price assignment. Resumed journeys without an assignment remain control with allocation `legacy` and are excluded from the comparison.

Superwall receives `scroll_benefits_experiment_id`, `scroll_benefits_variant` (`control` / `benefits`), `scroll_benefits_allocation` (`50_50` / `legacy`), `scroll_benefits_assigned_at` (Unix milliseconds), `scroll_benefits_screen_seen`, and `scroll_benefits_completed`. Seen is recorded only on the added screen; completed is recorded only on its Continue after a recorded view. Both flags persist. Screen reach also uses `scroll_bible_benefits_screen_seen` and the enrolled-journey key `versy_journey_scroll_bible_benefits_screen_seen`. Assignment storage is separated by tracking environment. Debug screen previews do not publish experiment or journey progress.

The added screen uses the existing cream and gold design, three localized benefits groups, the shared Continue button, and “No payment due now”; legal links remain on the final pricing screen. It has no artwork above the title. All four app languages are supported. A non-trial offering retains the existing reminder skip after the optional benefits screen.

The dashboard comparison `versy-scroll-benefits-v1` requires Bible Scroll, production tracking, the exact experiment ID, and allocation `50_50`. It compares assigned users, trials, paid conversion, APPU and final paywall reach using the existing install-cohort reports. The journey marks benefits as an optional branch so users who skip it do not create a false main-path drop. The experiment map labels this as prepared for the next build. The app must be released and dashboard changes deployed before production results appear.

## Data-tab yearly price comparison

A compact **Yearly prices** table below User journey compares the two v3 US reference
prices, $39.99 and $49.99 per year. It uses first installs on v1.2.6 or later across
all dates and languages, matching the experiment install cohort. Membership requires
production tracking, `yearly_price_experiment_id=versy_yearly_price_v3`, allocation
`50_50`, one of the two saved product IDs, and a valid `yearly_price_assigned_at`
(Unix milliseconds). Migrated and historical price assignments stay excluded.

Installs, APPU lift/Win %, APPU, trials, trial-to-paid, install-to-paid and refund rate
use the shared compact comparison table. Non-payers remain in the denominator.
Money follows each saved price assignment after the later of install and assignment,
including weekly purchases, renewals and refunds; pre-assignment subscription chains
are excluded. Free trials are not paid purchases. Empty cohorts remain empty and
missing proceeds stay unavailable. The existing Data request loads the four scalar
price attributes; snapshot schema v20 adds this aggregate comparison. No raw user
records are sent to the browser.

## Fixed yearly price and Widget hard paywalls (next release, October 29, 2026)

This supersedes the price/access splits described above. Standard yearly offers
now use the US $49.99 SKU at 100%, and Full/Shorter Widget both use hard paywalls.
Existing users migrate too. Bible Scroll remains dismissible with its weekly
option; Daily Gift retains its discounted SKU.

The analytics map shows one hard branch and one price branch, without counting
either as an A/B test. Data shows a separate fixed-price rollout without winner
estimates and labels the previous price comparison historical. The old price,
access and combined A/B cards reject fixed-policy assignments. Updated Widget users
remain in overall onboarding and note-flow totals, using their original enrollment
for lifetime outcomes. Country filters apply the same rules. See the
[October 29 reporting contract](native-paywall-analytics.md#october-29-2026-versy-fixed-price-and-hard-widget-paywalls)
for IDs, migration limits and release requirements.


## Offer contributions to APPU (October 30, 2026)

Versy APPU values now expose paid subscription counts and the product mix across
Data, A/B tests, native paywalls/placements, chart tooltips, and the app directory.
Click the counts below APPU for the detailed table. The experiment map offers a
hover summary and the same detail tables when a node is opened.

- **Main offer:** `com.arthurbuildsstuff.bible.yearly_3999_80` ($39.99) and
  `com.arthurbuildsstuff.bible.yearly_4999` ($49.99), grouped with separate subrows.
- **Side offer:** `com.arthurbuildsstuff.bible.Weekly`.
- **Recovery / daily gift:** `com.arthurbuildsstuff.bible.YearlyDiscount` ($16.99).
- **Other / historical:** all remaining products, including the retired $17.99
  `yearly_2999_80` main product. Unknown products are never guessed from amounts.

Prices are US references, not the amounts used in the calculation. Each contribution
is authoritative USD net proceeds for that product divided by the **same full user
cohort** as the adjacent APPU. The share column divides product net proceeds by total
net proceeds. Non-payers stay in the denominator. Refunds reduce the original product's
contribution; zero or negative overall proceeds have no percentage share or stacked bar.

Counts are distinct paid subscription chains **per product**, not charge counts or
trial starts. Renewals add proceeds without adding subscriptions, and refunds do not
undo a previously paid subscription. A plan switch can appear under both purchased
products. Product IDs come from the money event, or an unambiguous matching charge when
a refund/renewal omits its product. Native reports can also use the immutable verified
purchase context. The current assigned yearly product is never a substitute for the
bought product. Promotions on an existing SKU remain with that SKU; this report does
not infer recovery placement from discounted proceeds.

Install, assignment, language, country and ad-source filters stay unchanged. D7/D14
contributions use the matching mature cohort and outcome cutoff. The directory uses
its existing period-revenue/download denominator and a product aggregate from the same
revenue query, rather than borrowing the detail view's install-cohort revenue. Missing
amounts or totals that do not reconcile show an unavailable mix. Only aggregates leave
the server; subscription identities remain private. Snapshot schema v32 refreshes the
new report shape. No database migration, app release or new ingestion is needed.

## iOS yearly price retirement (December 9, 2026)

The updated iOS app splits new yearly assignments equally between €39.99 and €44.99
under `versy_yearly_price_3999_4499_v1` with allocation `50_50`. Existing assignments
to those prices retain their original price and timestamp. Users assigned €49.99
in the three-arm test switch to one of the two active prices and publish their
original assignment time in `yearly_price_retired_4999_assigned_at`.

The Data report retains the original €49.99 cohort as a hatched row and excludes
it from winner estimates and readiness. For migrated users, the row retains chains
that started before reassignment, including later renewals and refunds. Users from
that cohort do not also enter the active rows. The app release controls the split.

## iOS Spain recovery pricing (December 10, 2026)

Onboarding recovery and Daily Gift use the €19.99 yearly product for the Spanish
App Store. Other storefronts use the standard recovery product with its local
price. The fixed-offers report reads `recovery_price_rollout_*` and validates the
rollout ID and product pair. Results start at the stored assignment time and
include subsequent trial-free and main-offer purchase outcomes. The country
filter uses install geography. Offer assignment uses the Apple storefront.
The earlier randomized 50/50 recovery test keeps its own rows and timestamps.
