# Versy Content studio

Open [Content studio](https://analytics.versyapp.com/content) or [Reel radar](https://analytics.versyapp.com/reel-radar) with the owner passkey. Content studio opens on This week. Reel radar opens on All time to include historical estimates. Both use daily bars in Paris time. Switch dashboards from Tools. The agent runs the [content skill](../skills/versy-content/SKILL.md) and owns all changes. The browser only reads. It polls once a minute while visible. [Product pulse](versy-lab.md) and Content studio share the period controls, bar chart and expandable register styling.

Use `VERSY_CONTENT_LIVE=1 npm run --silent studio -- list` for the shared archive. Use the same prefix for reference, draft and reporting commands. The private R2 bucket holds original and delivery videos. Instagram credentials stay in the separate read-only collector. The studio has no publishing account and its publish switch is off. Do not copy production data back over a draft or schedule a post without explicit authorization.

## Local workflow

From ~/Dev/tap-and-swipe use Node 22.19 or newer, FFmpeg and ffprobe. Start `npm run studio:dev` on loopback port 8787. Reuse an existing Next dev server or start `npm run dev -- --hostname 127.0.0.1 --port 3277`. Visit http://127.0.0.1:3277/content. The local Worker uses persistent emulated SQLite and R2 under cloudflare/versy-content/.wrangler. Keep that folder between sessions. The local agent token rotates when the emulator starts. The emulator has no Instagram credentials and publishing stays off. Run `npm run --silent studio -- pull` to import current observations from Cloudflare. Production is a separate store. No implicit promotion of old drafts.

Run `npm run --silent studio -- list` to read source IDs, draft IDs and destinations. Use `npm run --silent studio -- source /path/to/source.json` with a canonical TikTok or Instagram URL, the date of the observation, integer view count, topic and what worked. Rechecking the same URL retains the original sourcing date. The December 3 capture includes this example.

```json
{
  "url":"https://www.tiktok.com/@clementblo/video/7705541228904959265",
  "observed":"2026-12-03", "views":149100,
  "hook":"Comment savoir s’il nous répond ?",
  "notes":"The speaker names a specific sign he expects when praying."
}
```

Create videos outside the service. Prepare a derivative from the approved master. Keep Instagram music rights and voice rights in scope.

```sh
ffmpeg -i "$MASTER" -vf scale=1080:1920 -c:v libx264 -pix_fmt yuv420p -crf 18 -maxrate 12M -bufsize 24M -c:a aac -ar 48000 -b:a 128k -movflags +faststart "$EXPORT"
npm run studio -- check "$EXPORT"
npm run studio -- draft /path/to/draft.json
```

The draft JSON accepts an optional stable UUID, the source UUID returned by the first command, an optional parent Reel UUID for a variation, title, language, style, final caption, file and optional masterFile. Supply created as UTC epoch milliseconds for historical exports. The default is now. Example structure follows.

```json
{
  "source":"<source UUID>", "language":"fr", "title":"La prière", "style":"Finn 2.5D", "videoStyle":"finn", "cta":"lock_screen",
  "caption":"Dieu m’entend-il quand je prie et que rien ne change ? #bible #jesus #chretien #verset",
  "file":"/path/to/priere-instagram.mp4", "masterFile":"/path/to/priere-4K.mp4"
}
```

Tag every new draft with both fields. Use cta values lock_screen (A, lock-screen verse), explain (B, Explain button), none or other. Use videoStyle values classic, finn (Finn 2.5D), courtyard (painted courtyard), pier (moonlit pier), fox_3d or other. Keep style for the detailed production label. Leave unverifiable tags unset. After a manual post, check the actual video and its permalink against the draft, then tag the published Reel ID separately. Never infer a CTA from the caption or copy tags across an entire topic. A publisher-managed draft retains tags when it goes live.

Use one stable ID per render. Check list before resubmitting after a timeout. To edit an existing draft, pass the record including id, asset and master without file paths. A new cut requires a new asset and ID. Verify captions and filenames before scheduling. Files upload to private R2 in 8 MiB parts up to 960 MiB each. Browser playback and 4K downloads use authenticated byte ranges. Only the Instagram export gets a two-hour HMAC URL during processing.

Use `archive /path/to/archive.json` for dated French Instagram evidence. Supply an array with title, style, caption, permalink, published and sampled in epoch milliseconds and integer views. An optional readings array contains ageMinutes and cumulative Instagram views from the original insights curve. Use verified /versy.bible.app/reel/ links. Imports are deduplicated by shortcode and linked to live media IDs when available. They never enter the publishing queue. Unknown distribution stays unknown. The Dec 14 comparatif.csv and courbes-meta.csv in Versy artifacts/Instagram-Versy-2026-12-14 provide the dated view snapshots. Archived samples use published time plus the original chart age. For these records the capture date is the report export time.

## Agent operations

Prefix shared commands with `VERSY_CONTENT_LIVE=1 npm run --silent studio --`. For local development, omit the variable. Use watch, refresh, pull and mirror only for local development.

| Command | Behavior |
| --- | --- |
| tag REEL_ID CTA VIDEO_STYLE | Apply verified labels to a draft or published Reel without changing its caption, counters or scheduling. Verify both fields via list. |
| list | Sources, original renders, variants, posts, queue, account health and publish switch |
| pull | Import missing Cloudflare counter samples and aggregate first opens into the local dashboard. Requires authenticated Wrangler. |
| mirror | Run pull once a minute while the local dashboard is open. Catch up on wake. |
| watch | Local fallback for a collector outage only. Stop with Ctrl+C when Cloudflare resumes. |
| refresh | Read @versy.bible.app from this Mac, import current views into the offline dashboard and show the last 24 hours with feed status |
| sync | On a connected Worker, verify account identity and fetch Reels from the latest 50 Instagram media items |
| preview REEL_ID ACCOUNT_ID [ISO] | Check live followers, language and next available slot without publishing |
| schedule REEL_ID ACCOUNT_ID ISO | Reserve an explicit slot with a UTC offset or Z. An unavailable time is rejected |
| cancel REEL_ID | Return a queued, processing or failed item to drafts before publish begins |
| resolve REEL_ID MEDIA_ID | Link a matching recent post after an ambiguous publish |
| resolve REEL_ID | Release a review hold only on confirmed EXPIRED or ERROR status |
| confirm-trial REEL_ID | Mark a synced Reel less than 24 hours old as a trial after checking native Instagram distribution |
| promotions | List active trials observed at 10,000 views or more within 24 hours, with the original media ID, handle and deadline |
| shared REEL_ID ISO | Record verified public graduation of a trial |
| history | Read cumulative Reel view observations from the last 30 days |
| impact | Match tracked views to eligible first opens using the same aggregate report as Reel radar. No individual identifiers leave the query |

The first slot is the earliest processing time. Cron ticks once a minute. A serial SQLite Durable Object handles reservations, checks the live Instagram identity and follower count again, creates one container and polls for FINISHED. It rechecks the local time window and spacing before media_publish. Direct posts use up to 200 followers. Trial posts above 200 use MANUAL graduation. The policy is deliberately stricter at exactly 200 than [Instagram eligibility](https://srt.facebook.com/help/instagram/1013292530224018/). Unclassified recent posts conservatively reserve three hours. Manual posts absent from the media API cannot be detected. Processing that crosses closing time moves to the next valid slot. Instagram rejection never triggers a direct fallback. A durable publishing record protects against repeated calls after timeouts. Review blocks that account until reconciled.

## Share winning trials

While connected, cron checks each known, unshared trial each minute during its first 24 elapsed hours. A reading of 10,000 or more by the deadline records qualification once. Late views, unknown distribution and direct posts cannot qualify. Instagram only exposes [manual sharing in the app or its own performance-based automatic graduation](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media). Keep MANUAL. A flag is a request to verify and share the original Reel. No API attempt to republish is made.

Check promotions on each agent pass. Verify the account, original media, current trial status, age and views before sharing. Only use Instagram’s native Share to everyone when authorized and available. Do not duplicate the video. Log the confirmed share timestamp. A previously shared Reel or expired window leaves the action queue. Detection depends on Meta reporting the views before the deadline. The local emulator has no live account and no autonomous Instagram actions.

## Measurement

[Reel radar](https://analytics.versyapp.com/reel-radar) groups latest cumulative views by publication date. A bar for Monday includes all recorded views for Reels posted on Monday, even when a viewer watched later. Total views and 10k+ Reels count each measured Reel once. Organic downloads estimates the additional iOS and Android first opens for Reels with enough matched data. Est. installs sums the positive lift of each platform after combining signed differences within that platform across the selected Reels. Divide by the combined matched views once for estimated conversion. Each platform uses the same matched views. A dash means no Reel qualifies. Unattributed first opens can include paid installs. Missing measurements stay separate from zero. The 10k+ filter uses lifetime counts. Ready to share uses confirmed active trials and the first 24 hours. Open a row for its observation history and matching first opens. Dotted segments span gaps longer than two hours.

Download conversion shows CTAs, video styles and combinations for the selected publication period and market. Matched Reels shows qualifying over published. Use the platform picker for iOS or Android. Within each group sum signed lift by platform and apply the zero floor separately, then divide by matched views. A dash means insufficient data. Round displayed installs to the nearest whole number. A zero can include less than half an estimated install. Keep unrounded lift for all calculations. Display conversion as installs per 1,000 matched views (‰). Individual group estimates may not sum to the top card because negative lift offsets other groups there. Compare matched topics, styles, markets and exposure ages before making a decision. A descriptive ranking does not establish a causal effect. Once 14 days of tracking and another day of reporting have elapsed, the production worker saves the aggregate so older estimates survive raw data expiry.

Content studio charts Sourcing, Scheduled, Iteration and Published. Scheduled counts pending slots by posting date in the account time zone. The calendar week starts Monday and includes upcoming slots through Sunday. Next 7 days starts today in each account’s time zone, independent of the graph period. It includes queued, processing and publishing videos. Review holds, drafts, cancelled and published posts are excluded. The account row expands to show times and titles when populated. Original drafts remain in All. The Queue filter spans all dates.

### Minute collection

Cloudflare runs the scheduled-only Worker in `cloudflare/reel-radar` for @versy.bible.app. It reads Meta counters every minute for the first 14 days after each publication, including trials and public posts. Stop at exactly 336 elapsed hours from the Instagram publication timestamp. Keep historical readings. Superwall refreshes about every 15 minutes. The worker has no public URL, publishing code, content queue or R2 binding. Store INSTAGRAM_TOKEN and SUPERWALL_KEY only as Worker secrets. Update the Instagram secret separately when renewing the Mac credential. Check each source in the private D1 health table after rotation. A partial Instagram result means one or more measured Reels were missing counters. The stored times are observation times. Meta can delay updates.

D1 keeps 60 days of minute counters and 38 days of overlapping aggregate reports. The deployed studio imports missing minutes from D1 automatically. For a local preview, run one `npm run --silent studio -- mirror` alongside studio:dev to update this Mac. The mirror reads D1 via Wrangler and records its minute cursor only after local import. It can stop or sleep without interrupting collection. Leave VERSY_CONTENT_LIVE unset. Use pull for a one-time catch-up. Do not copy tokens to the emulator. Network outages, missed API polls and time before collection started leave gaps.

Use `history` for timestamped raw observations and `impact` for estimated first opens per Reel. The dashboard compresses flat runs of observed consecutive minutes. It never fills missed polls with zeroes. A reading in the hour beginning at age 6 or 24 hours provides the corresponding checkpoint. [Meta’s cumulative media insights](https://developers.facebook.com/documentation/instagram-platform/reference/instagram-media/insights) can arrive late. Changes are newly reported views. Expand a Reel and open Minute readings to inspect new views beside same-minute iOS and Android totals in the target market.

### Account and market isolation

Use `lib/versy-content/markets.ts` as the source for verified tracking accounts. The language to country mapping is explicit. French uses only FR and Spanish uses only ES. Never mix Canada or Belgium into France, or Mexico into Spain. Require both the Reel language and account market to agree. Each country has its own reporting coverage, baseline and attribution weights. Missing or conflicting settings leave the Reel unscored. The current account is French only. Keep other-language videos in drafts until a matching account exists.

To add a tracking account after Arthur supplies it, verify its ID, username, language, market, time zone and read access. Add the public metadata to trackedAccounts. Add a language mapping only after its destination is clear. Use the private scheduled Worker secret named INSTAGRAM_TOKEN_ followed by its numeric ID. The original French account retains INSTAGRAM_TOKEN. Never reuse another account’s credential by default. Deploy the collector, queue and web changes together. Confirm D1 reel ownership, Superwall market coverage and a fresh counter before relying on the new market. Publishing stays off throughout.

The December 2026 historical imports preserve 1,142 chart readings across 23 French Reels and aggregate French first opens from December 2. A cumulative lifetime counter cannot reconstruct missed minutes. Do not spread an increase evenly across a gap.

### Estimating first opens

- France is the only market currently configured. Deduplicate Superwall first_seen by app and device inside each bounded raw query. Exclude sandbox, deleted, known paid, campaign-tagged and Apple Search Ads events. Keep unknown-source counts visible. Aggregate by platform and UTC minute. Leave a 15-minute reporting buffer and refresh about 166 hours of overlap to revise attribution. Preserve complete ranges locally for 38 days including baseline history. Cache files contain aggregate counts only.
- For historical matching, include each complete Instagram-only hour with new views in the first 24 hours from Meta Business Suite. Apply the 500-view minimum across the Reel, never per hour. Use the actual 15-, 30- and 60-minute checkpoints relative to publication. Use the platform baselines below. Weight each first open and its background by the Reel’s share of concurrent measured hourly gains, including smaller gains in the denominator. Other Reels with no hourly readings can still influence results. Exclude hours overlapping live attribution. Do not extrapolate to lifetime views.
- Display overall estimated installs and conversion in the list. Keep the 6 h and 24 h readings available for analysis. Quiet periods on one platform can offset earlier spikes on that platform.
- For live tracking require adjacent view counters for all tracked Reels under 14 days in that market, complete install follow-up and at least three comparable prior days. Skip missing readings and counter resets. No retrospective minute counts are fabricated.
- Estimate background traffic separately per platform from the same UTC hour on 3–7 previous days, except for Android in France from December 9, 2026 at 09:00 Paris. There, compare against the seven days before Reels launched. The 26 first opens split into 1, 8, 6 and 11 by successive six-hour UTC periods. Apply each count uniformly over that block across the seven days. The estimate assumes excess Android traffic during matched intervals comes from social activity. Reassess if paid Android acquisition resumes, store discovery changes or another channel starts contributing. Each eligible minute of new views competes for first opens from that minute through minute 29. Allocate each first open and its expected background once in proportion to competing views. Include all Reels before applying display filters.
- Divide weighted first opens above background by matched views. Display an exploratory estimate after at least 60 matched minutes and 500 matched views. These defaults and the 30-minute lag are modeling choices. Keep signed residuals per platform. Negative iOS lift cannot cancel positive Android lift or vice versa. Both platform contributions use the same total views because device-level viewer data is unavailable.
- First opens are a proxy for downloads. Unknown sources can include paid installs. Market, actual viewer geography, repeat views, unrelated traffic, other campaigns and delayed counters can all change the result. Do not claim person-level attribution or a causal conversion rate.

### Estimated proceeds

Estimate eight-day net proceeds in USD using the latest 28 full Paris install days with 192 hours of follow-up. Include non-payers and subtract refunds within that window. Apply the same non-paid acquisition filter as Reel matching. Use Superwall’s acquisition cohort history by country and platform. Multiply the positive estimate for each platform by its own net proceeds per install and add the results. Estimated APPU is that sum divided by total unrounded estimated installs. Show a dash for undefined APPU or missing required proceeds. These are projections using a changing benchmark, so historical dollar estimates can change. They cannot identify purchases from a particular Reel.

## Meta connection and future deployment

On December 17, 2026, the owner connected only @versy.bible.app (17841462956655740) to [Versy Campaign Management](https://developers.facebook.com/apps/1710404104093086/) in development. The Versy Content Studio FR configuration (3346836278844110) uses General business login, a 60-day system-user token and a required Instagram account. Meta accepted instagram_basic, instagram_content_publish and instagram_manage_insights. No messages, comments or ad assets are needed for this configuration. Keep existing advertising permissions separate.

To renew, use the app’s Instagram API setup with Unified Login and Generate token for the existing tester. Check the Versy portfolio and exact handle on the final review screen. Meta can preselect unrelated accounts. Rotate before the expected February 15, 2027 expiration and rerun the verification below. See [Meta’s Unified Login setup](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started). Additional destinations need explicit approval.

Use `refresh` for a single reading when the collector is stopped. It pages through media, samples Reels younger than 14 days and writes the observation times. The local queue receives no Instagram token. Check skipped URLs if the command exits nonzero. A true sharedToFeed value rules out a pending trial share. False or missing cannot establish that the post is a trial. Check Instagram directly. The local collector never publishes or shares content.

Keep credentials separate from the ad token. `npm run studio -- verify-account` reads VERSY_INSTAGRAM_TOKEN or macOS Keychain service versy-instagram-fr, account codex. It discovers the assigned account ID using Unified Login. Supply a numeric account ID explicitly for legacy login. It checks the handle, followers, recent media and latest Reel views read-only. A missing Reel leaves insights unverified. Publishing needs a separately authorized end-to-end post. This check neither stores the token nor enables publishing.

Use the private versy-content-private R2 bucket. Keep public R2 and workers.dev routes disabled. Deploy cloudflare/versy-content/wrangler.jsonc before binding the gateway. Use Wrangler secret input for sensitive values. Keep them out of the browser, repository, chat and shell arguments.

- CONTENT_ACCOUNTS is currently empty. Only after a separate publishing release, replace it with a secret JSON array with one object. Fields are id as a numeric string, handle versy.bible.app, language fr, country FR, zone Europe/Paris and token. Rotate before expiry.
- CONTENT_SIGNING_KEY is unused. The gateway blocks pull URLs while publishing is off. A future release needs a separate random signing secret of at least 32 bytes and a reviewed gateway change.
- CONTENT_AGENT_SHA256 is the lowercase hex SHA-256 digest of a random 64-character hex token in Keychain service versy-content, account codex. The agent sends that token only to analytics.versyapp.com with VERSY_CONTENT_LIVE=1. The token grants content operations only.
- Leave CONTENT_PUBLISH unset or off until separately enabled. Use on only after validating identity, permission scopes, storage and queue.

Release the Next owner check and dashboard, then cloudflare/versy-pulse/wrangler.jsonc. Verify that anonymous reads and browser writes fail, owner reads succeed, the agent can read the archive, and assets require authentication. Check both Workers with Wrangler deploy --dry-run before deployment. Tests use Node 22.19+ and simulated Graph calls.

```sh
node --import tsx --test scripts/tests/versy-cloud.test.mjs scripts/tests/versy-content.test.mjs scripts/tests/versy-pulse-auth.test.ts scripts/tests/analytics-page.test.ts scripts/tests/versy-lab.test.ts
```
