# Background app analytics

App reports can be served from private, persistent snapshots while a Cloudflare
Worker refreshes them every 30 minutes. These are disposable calculated reports,
not an event warehouse. Superwall and PostHog remain the sources of truth.

## Coverage

- Glow, Poky and Versy: overview, install cohorts, countries and onboarding for
  Today, Yesterday, Last 3 days, Last week, Last month and All time.
- Monthly A/B tests, native paywalls and Glow onboarding experience.
- Glow and Versy product activity for all six periods, monthly win-back reports,
  and Versy's legacy placement report.
- Directory cards share the same snapshots as their app's Data tab.

## Versy acquisition

The Versy detail page refreshes its three-week ROAS reports every five minutes while visible. The chart and both tables use Paris dates, booked Superwall proceeds converted to euros at the daily ECB rate, and EUR spend from the AppSprint Meta Marketing API. The chart's country filter uses delivery geography. The tables group campaign totals by target market. Each weekly return divides summed proceeds by summed spend.

The standalone server uses `SUPERWALL_VERSY_API_KEY` and `META_ACCESS_TOKEN` with read access to AppSprint. The page shows the timestamp of the last verified Meta fetch and flags delayed delivery. The cache keeps the last verified spend during a Meta outage. Scheduler requests always check the upstream providers. A host sharing the side dashboard's private aggregate snapshot can set `VERSY_ACQUISITION_SNAPSHOT` to its filesystem path. Local development discovers that file in the sibling Versy checkout when no Meta token is configured. The browser receives aggregates.

## Page performance

Data reports build and send only the all-language market slices selectable by the
page's country picker (all countries plus its top country choices). Aggregates
still include every user; no source events, money, dates or displayed metrics are
dropped. Existing snapshots receive the same projection on read, and refreshed
snapshots persist the smaller report. Detailed A/B reports keep their full shape.
The main chart streams independently of the monthly country comparison below it.

The snapshot cache deduplicates concurrent file reads and checks inode, modification
time and size after its short memory interval. An unchanged file is not read and
parsed again. Atomic refreshes still become visible after that interval. Report
projections run after source completeness validation and preserve update timestamps.

Compatible fallback keys must be explicitly allowlisted by a loader. Glow and
Versy's matched-ROAS Data reports may reuse the prior keyword-cohorts-v2 snapshot
while waiting for scheduled refresh, retaining its original timestamp and clearing
the retired estimated ratio. The UI requires the strict matched-period basis before
showing realized ROAS. There is no fallback across arbitrary schema versions, apps
or periods, and forced refreshes always run the current loader.

Website funnels, editable notes and individual user-journey lookups stay live.
All existing dashboard permissions still apply. Snapshot files must never be
served publicly, uploaded to the public video bucket, or included in builds.

Versy's Meta ROAS uses individual production transaction records from the Query API,
not either revenue chart endpoint. Both `roas` and `netProceeds` chart responses
were observed omitting new renewals on successive days in November 2026. Revenue
is grouped by the transaction's recorded acquisition campaign and UTC install day.
Repeated notifications are deduplicated by subscription/transaction and charge or
refund; the latest attribution and ingestion version wins. Refunds are negative,
free trial starts add no money, and missing paid amounts or truncated responses
fail the refresh. These are reported proceeds, including Apple renewal events
received before their paid-period start, not a settlement report. Spend continues
to come from the `adSpend` chart by UTC calendar day.

The daily table hatches the cohort seven calendar days ago because its late-day installs can still be in trial. The weekly table shows three rolling seven-day periods and marks the latest one unfinished. The scheduler refreshes ROAS first and retains complete cached reports if a source fails.

## Enable on Coolify

1. Add a persistent volume mounted at `/app/analytics-cache`. It must be writable
   by UID/GID 1001. The Docker image creates that directory with those permissions;
   a host bind mount needs matching ownership on the host too.
2. Set `ANALYTICS_SNAPSHOT_DIR=/app/analytics-cache` in the application's runtime
   environment. Keep the existing `CRON_SECRET` configured. No database migration.
3. Deploy the application with the new `/api/cron/analytics-refresh` POST endpoint.
4. Configure and deploy the Worker below, then verify its first runs in Workers Logs.

Production only enables persistence when `ANALYTICS_SNAPSHOT_DIR` is explicitly
set. Without it, reports keep a short memory cache and the refresh endpoint returns
503, rather than claiming that container-local files are durable. Development uses
`.cache/analytics` (ignored by Git and Docker) unless a directory is supplied.
Development refreshes stale snapshots on demand after 30 minutes, since it has no
external scheduler. Production always serves the saved snapshot.

This implementation targets the existing single Next.js application process. Use
one scheduler. Multiple replicas must share the mounted directory, and a distributed
refresh lock should be added before scaling out; in-process requests are deduplicated.

## Versy dashboard

A separate Cloudflare schedule runs at minutes 02, 12, 22, 32, 42 and 52 UTC.
It uses the same protected refresh endpoint and private volume. Its fixed jobs
are `meta-history`, `lab-ios`, `lab-android` and, every four hours at minute 02,
`reel-benchmarks`. Each uses appId `versy` and period `month`. Failed jobs
retain the previous snapshot and do not block later jobs.

- Meta ads refreshes the 60-day report, session coverage and ECB reference
  rates together. Each reload fetches today's Meta totals and country delivery,
  plus new Superwall results for every Paris install date still within 192 hours.
  The live query keeps the full lookback for attribution and transaction ownership.
  Live rows replace whole dates, including disappeared rows. Earlier corrections
  arrive with the next scheduled report. A missing history, Paris date change or
  history at least 30 minutes old triggers a full refresh on demand.
- Product pulse starts with saved results up to 15 minutes old and independently
  rechecks the visible sources on every visit. Never use stale forecasts or
  significance for decisions. Combinations keep their existing five-minute cache.
- Reel radar precomputes the D8 reference from complete days. Both content
  tools continue to request current content, readings and first opens on load.

Deploy the web app before updating the Worker. To warm a new volume immediately,
submit the four fixed jobs once through the same authenticated endpoint. Success
returns only the job identity and snapshot update time.

## Cloudflare scheduler

From the repository root, using an authenticated Cloudflare account:

```sh
npx wrangler secret put CRON_SECRET --config cloudflare/analytics-refresh/wrangler.jsonc
npx wrangler deploy --config cloudflare/analytics-refresh/wrangler.jsonc
```

Enter the existing application's secret at the prompt; never commit it. Verify
`ANALYTICS_ORIGIN` in the configuration before deployment. It must be the canonical
HTTPS origin with no redirects. The Worker has no public fetch endpoint.

Glow starts at :00/:30, Poky at :10/:40, and Versy at :20/:50 (UTC). Each app is
refreshed every 30 minutes, with sequential report jobs to limit provider load.
There are 37 report jobs across all three apps in a full cycle. Each request
refreshes exactly one allowlisted report and returns only job metadata.

The Worker continues other jobs if one fails and marks the scheduled invocation
failed afterward. Enable failure alerts in Cloudflare and inspect Workers Logs.
It caps each request at 110 seconds and the batch at 13 minutes. If upstream queries
repeatedly exceed that budget, use a server-side job runner/queue rather than
increasing concurrency or relying on a long request through the proxy. The current
code does not detach work after sending a response or claim success for queued work.

To warm a specific snapshot or retry a failed job from a trusted terminal:

```sh
curl --fail-with-body https://tap-and-swipe.com/api/cron/analytics-refresh \
  -H "Authorization: Bearer $CRON_SECRET" \
  -H 'Content-Type: application/json' \
  --data '{"appId":"glow","kind":"experiments","period":"month"}'
```

See `lib/analytics-refresh-jobs.ts` for the full finite job list. Scheduled jobs also
warm empty caches, so a first visitor is not necessary. Before warmup completes,
a missing snapshot loads live once and saves a complete result.

## Freshness and failure behavior

- Readers use saved results even while a refresh is running or overdue. Timestamp
  labels show each report's last successful update; after an hour they flag delay.
  The Data tab, A/B tests, product activity and paywalls may have different timestamps.
- A new successful report is written to a private temporary file and atomically
  renamed. Readers never see a partially written file. Chart Dates round-trip as Dates.
- Upstream errors and reports with unavailable, limited or truncated sections do
  not replace a complete snapshot. The cron returns 502 so failure is observable.
  With no prior snapshot, the existing incomplete/unavailable UI remains available.
- Snapshot read errors fall back to live loading; a write failure does not turn usable
  live results into a page error, but it fails a scheduled refresh.
- Snapshot files include only report output, never provider credentials. Product
  reports still contain private analytics and must be treated as private data.
- Bump `VERSION` in `lib/analytics-snapshot.ts` when report shapes or metric definitions
  change. Old versions can be deleted after rollout; a new version needs warmup.
- Calendar-day labels use the last saved window until the next successful refresh,
  including just after Paris midnight. Check the update timestamp when comparing days.

## Verification

```sh
npx tsx --test scripts/tests/analytics-snapshot.test.ts scripts/tests/analytics-refresh.test.ts scripts/tests/analytics-routes.test.ts scripts/tests/analytics-page.test.ts
npx tsc --noEmit
npm run build
```

The tests use temporary files and mocked report providers, with no production data
or database access. Deployment and successful live warmup are separate checks.

Cloudflare references: [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
and [Worker limits](https://developers.cloudflare.com/workers/platform/limits/).

## Production rollout

Enabled on October 11, 2026 for `https://tap-and-swipe.com`:
- Coolify mounts its named `analytics-cache` volume at `/app/analytics-cache`.
- Product report read credentials are configured as runtime-only environment values.
- Worker `tap-and-swipe-analytics-refresh` uses the application's existing cron secret.
- Cloudflare's scheduled Versy invocation and a remote Poky scheduled-handler test
  both completed successfully. The cron endpoint rejects unauthenticated requests.

Workers uses `redirect: "manual"`; redirects fail the HTTP success check without
forwarding the secret. An unavailable statistical sample-size estimate is valid
report output and does not block caching. Actual missing/failed/truncated source
reports still fail refresh. Glow's trial comparison retains explicit query caps
(5,000 starts and 100,000 activity rows), with an extra row to detect truncation;
its original 300-start cap was below the production monthly cohort size.

## Versy reviews in Dot

The private Versy page and the scheduler use `content/versy/analytics-checks.json`.
Use an ISO timestamp with an offset for each check and a stable ID. A changed
deadline creates a new due event. Remove checks when they are completed. The
Worker checks every five minutes and catches up on pending checks up to seven
days late. It retries unsuccessful deliveries with the same event ID.

Add **Versy Analytics** as a private ChatGPT MCP plugin at
`https://versy-analytics-dot.glowdaily.app/mcp`. Choose OAuth and enable
Client ID Metadata Documents. The connection code is stored in macOS Keychain
under service `versy-analytics-dot`, account `codex`. Enter it on the Versy
Analytics consent page. The Worker stores only its hash as
`VERSY_DOT_CONNECT_SHA256`. Rotating the hash invalidates the consent grant and
the event subscription.

After connecting, tell Dot to subscribe to `versy.analytics.review.due`. Each
event provides a `check_id`. Dot reads that check with
`read_versy_review_plan`, uses the relevant report or Superwall query, and
returns the result privately. Keep experiment, spend and price changes subject
to the operator’s approval.

The read-only tools use the server's Versy dashboard data and Superwall
credentials. Ad hoc requests can select the iOS or Android app, dataset, date
range, country and grouping. The server composes ClickHouse SQL for supported
aggregate views. Note-test cohorts use a separate query based on the saved
randomized assignments and install country.

### Private review schedule

The analytics Worker can add private checks to the authenticated review plan.
Keep the optional `VERSY_REVIEW_BRIEF` JSON in a Worker secret. Its fields
are `start` (fixed activation time in epoch milliseconds), `common`, `first`,
`daily`, `watch` and `background` (nonempty text). Preserve `start` on edits
to avoid repeating the first review. Keep the actual brief out of the repo.

The existing five-minute trigger collects platform-level subscription totals
about every ten minutes while the subscription is active. The Worker retains
about one day of aggregate readings. It computes changes over 10 minutes,
1 hour, 6 hours and 24 hours when comparable readings exist, taking UTC date
boundaries into account. These deltas include late postings. The reference
is a simple hourly mean over seven completed UTC days.

The first review runs once. Hourly checks start at the first whole hour at
least 30 minutes after activation. The 09:00 Europe/Lisbon daily review
replaces that hour's scan. Additional checks can flag an unusual revenue
movement between scans. Thresholds request investigation. They do not
establish statistical significance. The signed callback carries only a
check ID. An authenticated full plan read exposes subscription expiry,
last successful delivery, last targeted lookup and sample freshness in
`monitor`. A lookup does not confirm completion of the analysis.

Removing the optional secret disables these extra checks. It leaves the
regular dashboard review dates and the existing subscription intact.

The current review scope includes both platform experiment and onboarding
reports and the separate iOS release and widget reports. General reports
can take up to 85 seconds on cold reads. Check `cohortDataAvailable` and
the freshness of each subsection before interpreting an empty list.
A historical product snapshot can include much fresher Superwall sections.
The private plan contains the detailed instructions.

Run the scheduler and receipt tests with
`npx tsx --test scripts/tests/versy-dot.test.ts scripts/tests/versy-watch.test.ts`.
