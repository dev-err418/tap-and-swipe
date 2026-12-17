# Versy Content studio

The viewing surface is /content in Tap & Swipe. The agent runs the [content skill](../skills/versy-content/SKILL.md) and owns all changes. The browser only reads. It polls once a minute while visible. Use the existing owner login in production. [Product pulse](versy-lab.md) and Content studio share the period controls, bar chart and expandable register styling.

## Local workflow

From ~/Dev/tap-and-swipe use Node 22.19 or newer, FFmpeg and ffprobe. Start `npm run studio:dev` on loopback port 8787. Reuse an existing Next dev server or start `npm run dev -- --hostname 127.0.0.1 --port 3277`. Visit http://127.0.0.1:3277/content. The local Worker uses persistent emulated SQLite and R2 under cloudflare/versy-content/.wrangler. Keep that folder between sessions. The local agent token rotates when the emulator starts. The emulator has no Instagram credentials and publishing stays off. Run `npm run --silent studio -- refresh` to import current account observations from this Mac. Production is a separate store. No implicit promotion of old drafts.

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
  "source":"<source UUID>", "language":"fr", "title":"La prière", "style":"Finn 2.5D",
  "caption":"Dieu m’entend-il quand je prie et que rien ne change ? #bible #jesus #chretien #verset",
  "file":"/path/to/priere-instagram.mp4", "masterFile":"/path/to/priere-4K.mp4"
}
```

Use one stable ID per render. Check list before resubmitting after a timeout. To edit an existing draft, pass the record including id, asset and master without file paths. A new cut requires a new asset and ID. Verify captions and filenames before scheduling. Files upload to private R2 in 8 MiB parts up to 960 MiB each. Browser playback and 4K downloads use authenticated byte ranges. Only the Instagram export gets a two-hour HMAC URL during processing.

Use `archive /path/to/archive.json` for dated French Instagram evidence. Supply an array with title, style, caption, permalink, published and sampled in epoch milliseconds and integer views. An optional readings array contains ageMinutes and cumulative Instagram views from the original insights curve. Use verified /versy.bible.app/reel/ links. Imports are deduplicated by shortcode and linked to live media IDs when available. They never enter the publishing queue. Unknown distribution stays unknown. The Dec 14 comparatif.csv and courbes-meta.csv in Versy artifacts/Instagram-Versy-2026-12-14 provide the dated view snapshots. Archived samples use published time plus the original chart age. For these records the capture date is the report export time.

## Agent operations

Prefix each command with `npm run --silent studio --`. The default target is local. The current task authorizes local work only.

| Command | Behavior |
| --- | --- |
| list | Sources, original renders, variants, posts, queue, account health and publish switch |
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
| impact | Match tracked views to eligible first opens using the local Superwall key. No individual identifiers leave the query |

The first slot is the earliest processing time. Cron ticks once a minute. A serial SQLite Durable Object handles reservations, checks the live Instagram identity and follower count again, creates one container and polls for FINISHED. It rechecks the local time window and spacing before media_publish. Direct posts use up to 200 followers. Trial posts above 200 use MANUAL graduation. The policy is deliberately stricter at exactly 200 than [Instagram eligibility](https://srt.facebook.com/help/instagram/1013292530224018/). Unclassified recent posts conservatively reserve three hours. Manual posts absent from the media API cannot be detected. Processing that crosses closing time moves to the next valid slot. Instagram rejection never triggers a direct fallback. A durable publishing record protects against repeated calls after timeouts. Review blocks that account until reconciled.

## Share winning trials

While connected, cron checks each known, unshared trial every five minutes during its first 24 elapsed hours, plus a final check in the last minute. A reading of 10,000 or more by the deadline records qualification once. Late views, unknown distribution and direct posts cannot qualify. Instagram only exposes [manual sharing in the app or its own performance-based automatic graduation](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media). Keep MANUAL. A flag is a request to verify and share the original Reel. No API attempt to republish is made.

Check promotions on each agent pass. Verify the account, original media, current trial status, age and views before sharing. Only use Instagram’s native Share to everyone when authorized and available. Do not duplicate the video. Log the confirmed share timestamp. A previously shared Reel or expired window leaves the action queue. Detection depends on Meta reporting the views before the deadline. The local emulator has no live account and no autonomous Instagram actions.

## Measurement

The four cards chart unique sources by initial observation, original renders and variations by creation date, and posts by publication date. Reporting days and weeks use Paris time and Mondays. A published render still contributes its creation milestone. All shows it once. Queue includes all dates. Use the account’s IANA time zone for dispatch.

The hourly sync collects cumulative views on Reels up to 30 days old. The first reading during hours 6–7 and 24–25 supplies each checkpoint. A late import cannot recover missed checkpoints. Hourly view differences require both boundary samples within ten minutes, no counter resets, and coverage of the tracked Reels. Match complete UTC hours from the latest 166 hours of Superwall first_seen by install country and platform. Exclude known paid sources, campaign IDs and Apple Search Ads. Unattributed installs may include paid traffic. A market-hour needs 500 tracked views and one Reel with at least 60% of the views. Assign that context once. Show first opens per 10,000 total tracked views in the qualifying hours. Market is a target country, not the viewer’s proven location. The rate is a comparison proxy. No person-level link or causal conversion is established. Review boosts, public graduation, store experiments and missing posts before interpreting it.

## Meta connection and future deployment

On December 17, 2026, the owner connected only @versy.bible.app (17841462956655740) to [Versy Campaign Management](https://developers.facebook.com/apps/1710404104093086/) in development. The Versy Content Studio FR configuration (3346836278844110) uses General business login, a 60-day system-user token and a required Instagram account. Meta accepted instagram_basic, instagram_content_publish and instagram_manage_insights. No messages, comments or ad assets are needed for this configuration. Keep existing advertising permissions separate.

To renew, use the app’s Instagram API setup with Unified Login and Generate token for the existing tester. Check the Versy portfolio and exact handle on the final review screen. Meta can preselect unrelated accounts. Rotate before the expected February 15, 2027 expiration and rerun the verification below. See [Meta’s Unified Login setup](https://developers.facebook.com/documentation/instagram-platform/instagram-api-with-unified-login/get-started). Additional destinations need explicit approval.

For a local review, run `refresh` before reading the dashboard. It reads the latest 50 media items, samples Reels up to 30 days old and writes the actual observation times. The Worker receives no Instagram token. Check skipped URLs if the command exits nonzero. A true sharedToFeed value rules out a pending trial share. False or missing cannot establish that the post is a trial. Check Instagram directly. The local archive has no scheduled checks or automatic sharing.

Keep credentials separate from the ad token. `npm run studio -- verify-account` reads VERSY_INSTAGRAM_TOKEN or macOS Keychain service versy-instagram-fr, account codex. It discovers the assigned account ID using Unified Login. Supply a numeric account ID explicitly for legacy login. It checks the handle, followers, recent media and latest Reel views read-only. A missing Reel leaves insights unverified. Publishing needs a separately authorized end-to-end post. This check neither stores the token nor enables publishing.

Only after a separate release decision, provision the private versy-content-private R2 bucket. Keep public R2 and workers.dev routes disabled. Deploy cloudflare/versy-content/wrangler.jsonc before binding the gateway. Configure these Worker secrets through Wrangler secret input, never in the browser, repository, chat or shell arguments.

- CONTENT_ACCOUNTS is a JSON array with one object. Fields are id as a numeric string, handle versy.bible.app, language fr, country FR, zone Europe/Paris and token. Rotate before expiry.
- CONTENT_SIGNING_KEY is a separate random secret of at least 32 bytes.
- CONTENT_AGENT_SHA256 is the lowercase hex SHA-256 digest of a random 64-character hex token in Keychain service versy-content, account codex. The agent sends that token only to analytics.versyapp.com with VERSY_CONTENT_LIVE=1. The token grants content operations only.
- Leave CONTENT_PUBLISH unset or off until separately enabled. Use on only after validating identity, permission scopes, storage and queue.

Release the Next owner check and dashboard, then cloudflare/versy-pulse/wrangler.jsonc. Verify that anonymous reads and browser writes fail, owner reads succeed, the agent can sync, and assets require authentication or a valid expiring signature. Check both Workers with Wrangler deploy --dry-run before deployment. Tests use Node 22.19+ and simulated Graph calls.

```sh
node --import tsx --test scripts/tests/versy-content.test.mjs scripts/tests/versy-pulse-auth.test.ts scripts/tests/analytics-page.test.ts scripts/tests/versy-lab.test.ts
```
