# Glow: Journal VS Practice

The tabbed iOS app starts `journal_vs_practice_v2` with 30% Journal and 70% Practice.
The original experiment ended October 1, 2026. Its assignments and results remain
separate. Eligible users receive the same main feature on Affirmations and Daily
across launches. Practice hides Journal prompts, history and stats while preserving
saved entries. The test is independent of onboarding and pricing.

Source of truth: Glow's `native/Glow/JournalPracticeExperiment.swift` and `native/JOURNAL-PRACTICE-EXPERIMENT.md`. No remote configuration, analytics database, ingestion endpoint, Superwall campaign or SDK placement.

Debug builds allow manual Journal/Practice previews without Premium; this does not grant an entitlement or unlock other features. Release retains the same Premium requirement for both arms. Automatic journal prompts still require a real entitlement. All preview activity remains excluded from production reporting.

## Contract

Custom Superwall scalar JSON string: `gjp1_journal_vs_practice_v2`.

Fields: `schema: 1`, `experiment: journal_vs_practice_v2`, `environment`, `variant: journal | practice`, `assignedAt`, `updatedAt`, `language`, `randomized: true`, `days`. Timestamps use Unix milliseconds. `days` has keys `0`...`30` and values `{ sessions: number, active: true, opens: number }`. No journal text, mood, profile or audio content.

Enroll after onboarding on an active visit with an initialized SDK identity, before home use. Includes new installs and upgrading users, paid and unpaid. Local state scopes to environment and SDK user ID and persists before publish. No cross-device or reinstall guarantee. Debug = development; release sandbox receipt = sandbox. Query `sw.user_attributes_rep FINAL`, `isSandbox=0`, `isDeleted=0`, `ts<now()`, plus production/randomized payload validation.

Dates select **assignment cohorts**, with follow-up through now. Return means foreground activity, not subscription survival:

- D1/D7/D30 use elapsed 24-hour windows `[N×24h, (N+1)×24h)` after enrollment. Entire window must have elapsed to qualify. Non-returners stay in the denominator. Immature rates are null/“—”.
- Sessions: cold launch, or return after >=30 minutes background. Ignore inactive interruptions. Shorter returns mark active but do not start sessions. Continuous foreground use is not a new return until another foreground entry.
- Sessions/user/day: calculate each assigned user's recorded sessions / their elapsed days since assignment through report time, then take the arithmetic mean of those user rates. A user aged 5 days uses 5 days; one aged 8 days uses 8. Include inactive days and users who never return, using report time rather than the last activity timestamp. Partial days use fractional elapsed time after the first day; the first day counts as at least 1 day so a fresh assignment cannot produce an inflated rate. Native activity is bounded to days 0–30, so the observation denominator caps at 31 days for older cohorts. The date range selects assignments, including upgrades.
- Successful manual opens from Affirmations and Daily are recorded as `opens`; they are not the session metric. Settings and automatic journal openings are not feature opens.

`lib/journal-practice-queries.ts` uses keyset pagination, capped at 200k attributes; page failures/cap return unavailable, not partial totals. `lib/journal-practice-analytics.ts` validates and aggregates server-side; only aggregates reach the browser. Malformed/conflicting users produce warnings. SDK delivery is eventual; offline activity needs later sync and recent results may undercount. No synthetic production records, historical backfills or automatic winner/significance claims.

## Release checklist

The A/B results card uses `AppExperimentLayout`, `ExperimentStats` comparison charts and readiness rings, and the shared table, column styles, and Variant A/B badges, like the other tests. The card shows D1/D7 return comparisons, which use each window's mature eligible users and returning users. Sessions/user/day includes all assigned users immediately and uses the actual sample variance of their individual observed daily session rates; sessions are not treated as independent users. The chart and table use the same arithmetic mean, so every user has equal weight despite different ages. This descriptive comparison mixes observation ages and does not isolate a fixed-age treatment effect. The shared model estimates chance to win only when both arms have sufficient data and there are no validation warnings. It makes no automatic winner declaration. No revenue or country filters are fabricated. Empty, unavailable, and immature return values remain distinct. Table denominator details are on hover, with no explanatory footer.

1. Ship the native app and deploy the dashboard separately. Source configuration does not prove App Store rollout.
2. Verify production v2 ingestion, allocation counts, mature denominators and environment exclusion. Earlier builds cannot enroll users remotely.
3. Use a new experiment ID if changing a live treatment or measurement definition.

Tests: `npx tsx --test scripts/tests/journal-practice.test.ts scripts/tests/app-experiment-map.test.ts`. Native: `JournalPracticeTests`, `DailyJournalTests`.
