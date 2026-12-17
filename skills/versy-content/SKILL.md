---
name: versy-content
description: Source, create, localize, iterate, archive, schedule and measure organic Versy Instagram Reels for Content studio. Use for the Versy IG video workflow and Trial Reels, separate from paid Meta campaigns and native app experiments.
---

# Versy Content studio

Work from ~/Dev/tap-and-swipe. Read docs/versy-content.md for schemas and commands and the France organic Reels entry in ../apps/versy-app/analytics-dashboard/STRATEGY.md. Run npm run --silent studio -- list first. The dashboard is read-only. You own the research, files, captions, references, uploads, metadata and verification. Never assign data entry to Arthur.

The current workspace is local only. Leave VERSY_CONTENT_LIVE unset. If the local queue is down, start npm run studio:dev with Node 22.19+ and retry. Do not deploy, enable publishing or schedule public posts based on a draft request. Before publication, require authorization covering the destination, videos and timing. A request to create or iterate ends with saved drafts unless that authorization already exists.

## Sourcing

Check recent and leading posts on both https://www.tiktok.com/@clementblo and https://www.tiktok.com/@frag.jesus. Use the permitted viewing tools and any additional accounts specified by Arthur. Compare view counts, age, hook, reveal, timing and CTA within each creator. Prefer an unusually strong result for comparable post age. Record the canonical video link, date checked, actual views and reusable technique with the source command. Never count likes as views. If access fails, use dated evidence and identify it. The Dec 3 profile capture is in ../apps/versy-app/artifacts/clementblo-tiktok-2026-12-03. Check prior subjects, styles, captions and publication history before choosing a new one. Use original dialogue, visuals and authorized audio.

## Creation

Render locally in ../apps/versy-app/artifacts. Start from the relevant working production directory, copy into a new project and preserve prior masters. Read Versy-Doute-Cour-FR/production/README.md for the painted courtyard, Versy-Trials-FR-14-decembre/production for Finn 2.5D and classic, and versy-videos-tiktok-2026-12-04/de-es for language variants. Use the existing render and QA scripts. Keep the requested style. Ask a clear question immediately, answer through the dialogue, show Versy on the phone as the feature is described, show the correct localized lock-screen verse without an artificial clock change, highlight it with the reading and end on a clear takeaway. Verify verse and translation. Use the explanation flow only when called for.

For French use Yann and François Louis where available. Retrieve ElevenLabs credentials only inside the request process from Keychain service versy-elevenlabs, account codex. Send only to ElevenLabs. Keep speech clear over licensed music and use fire ambience only with visible fire. Inspect hands, eyelines, subtitle timing, verse legibility, audio and final frame. Write a short localized question and relevant hashtags. Keep the 4K master and deliver its link. Export a separate 1080 × 1920 Instagram MP4. Run studio check and studio draft, then verify both assets via list. State any missing rights, unverified status or reused voice takes.

## Iteration

Keep a common topic, reference, spoken track, CTA and caption for a style comparison. Change one variable at a time. Link each new export to its parent ID. Default comparison for a requested French batch is Finn 2.5D and classic. The courtyard is another established option. Record localized renders as distinct files. Never infer that a previously exported file is safe to repost just because it has no API ID.

## Published

For local results run `npm run --silent studio -- refresh` on Arthur’s Mac, then re-read list. Check skipped URLs. The Keychain credential stays outside the emulator. Report the last 24 hours and check the profile before any sharing decision. Skip a Reel already shared to the feed. A missing or false feed flag alone cannot establish trial status. The local archive does not run the live Worker watch or manage distribution. Use the connected Worker commands below only after release.

Only French content goes to @versy.bible.app, France, Europe/Paris. Keep other languages in drafts until another destination is explicitly added. Verify the spoken language, verse, overlays, caption and account. Use sync and preview, then schedule the approved slot and verify it through list. The backend checks followers at dispatch. Up to and including 200 posts directly. Above 200 uses a manual Trial Reel. Keep at least three elapsed hours between trials on the same account, inside 07:00 inclusive to 22:00 exclusive in the local market. Never substitute a public post for a refused trial. Keep manual graduation. At each review run npm run --silent studio -- promotions. Check the original account and media, that it is still a trial, and that at least 10,000 Instagram views were observed in the first 24 hours. Treat an imported Reel as unknown until native confirmation, then use confirm-trial. If authorized and still within 24 hours, share the original qualifying Reel through Instagram’s native Share to everyone. The official API has no custom threshold switch. If native sharing is unavailable, surface the precise Reel link and deadline. Never upload a second copy, silently enable Instagram’s performance rule or claim success from a threshold flag. Log verified sharing time with shared. On review, reconcile the existing media ID before taking another action. Never retry a possibly successful publication.

For results use studio history and studio impact. Keep platform, country, sample freshness, 6 h and 24 h counts and promotion times visible. Treat first opens per 10,000 views as context. Never claim a specific download came from a Reel. Update the strategy log when evidence or a decision changes. Report local files, stored drafts, scheduled slots and verified published URLs separately.
