# 09: Daily and weekly newsletters that cover everything since the last send

**What to build:** Each subscriber gets what the product promises. Only two cadences remain:

- **Daily:** one email per New York calendar day.
- **Weekly:** one email every 7 New York calendar days. Today it slips to the 8th day on
  timing jitter.

Legacy `hourly` and `custom` rows are treated as daily, with no database change.

Each email covers the stories published since that subscriber's previous send, capped at 2 days
(daily) or 7 days (weekly). Today every email covers only the last 24 hours, so a weekly reader
misses six days.

Each email lists at most 40 stories and links to the site for the rest, which keeps every email
under Gmail's ~102 KB clipping limit. The subject and heading name the right period.

**Blocked by:** 03

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

<!-- Answer to run 20261212-141909's question: the e2e command was configured too early by the lead and has been removed. No browser suite exists until ticket 04 lands, so this ticket has no browser check; do not add or stub an e2e script. -->

## Acceptance criteria

- [ ] [critical] Eligibility uses New York calendar days. Daily: eligible when there is no previous send, or the previous send was on an earlier New York date (as today). Weekly: eligible when there is no previous send, or the previous send's New York date is at least 7 calendar days before today's. `hourly` and `custom` subscriptions follow the daily rule. A 21-day simulation at the cron time with ±1 hour jitter in both directions proves it:
  - Daily gets exactly 21 sends.
  - Weekly gets exactly 3 sends, 7 days apart.
  - Hourly and custom behave exactly like daily.
- [ ] [critical] The article window starts at the subscription's previous `last_sent_at` (the value read before any claim) and ends at the run time. It is capped at 2 days back for daily and 7 days back for weekly. With no previous send it is 24 hours (daily) or 7 days (weekly). Unit tests cover:
  - a weekly reader receiving stories from 6 days ago;
  - a daily reader whose previous send was 30 hours ago receiving a 29-hour-old story;
  - a daily reader never receiving a story older than 2 days;
  - the previous-send boundary being exclusive.
- [ ] [critical] An email contains at most 40 stories in every article mode, including `all_missed`. When more stories qualified, the email says how many more there are and links to the site homepage (`APP_BASE_URL`) through the existing click tracking. Stories that were not included are not recorded as sent. They are not carried over to later emails: the "see all" link is how readers reach them (owner decision, 2026-12-12).
- [ ] [critical] With 40 stories whose titles and summaries are 300 characters each, both sponsor slots filled and the longest tracking URLs, the rendered HTML is below 100,000 bytes in both the standard and compact formats. The unsubscribe link and the mailing address appear within the first 100,000 bytes. A unit test measures this.
- [ ] The subject, heading and plain-text version name the period:
  - daily: "today's" / "since yesterday";
  - weekly: "this week's" / "the past week".

  "Your daily roundup" appears only in daily emails. Unit tests cover both frequencies and singular/plural counts. No email says "last 24 hours" unless its window is 24 hours.
- [ ] The email analytics "Articles delivered" total counts only sends with status `sent`. A unit test covers skipped and failed rows.
- [ ] `PROJECT_OVERVIEW.md` §10 and the README newsletter section describe the cadences, windows and cap accurately.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Ticket 03's claim, idempotency, partial and sent-history behaviour.
- The delivery modes from tickets 01–02.
- Personalization ranking and fallback rules, apart from the cap.
- The cron schedule (`vercel.json`).
- The stored values of existing subscriptions.

## Decisions

- Owner decision D2: Daily and Weekly only, on the existing daily cron. Legacy Hourly and Custom are treated as Daily in code, with no database change. The window runs since the last send, capped at 2 days (daily) or 7 days (weekly). Cap of 40 stories with a "see all" link.
- Stories beyond the 40-story cap are reachable only through the "see all" link; each email still covers only what was published since the previous send (owner answer to run 20261212-143051's question, 2026-12-12).
- The RSS feeds hold only a few days of stories, so a weekly email covers what is still in the feeds. Document this limit rather than adding storage.

## Relevant files

- lib/newsletter.ts
- lib/personalization.ts
- app/api/send-newsletter/route.ts
- app/api/email-analytics/route.ts
- tests/newsletter-send.test.mjs
- tests/personalization.test.mjs
- tests/newsletter-routes.test.mjs
- PROJECT_OVERVIEW.md
- README.md

## Security

- No email addresses or tokens in new log lines.

## Out of scope

- The subscription forms, the account settings options and API validation (ticket 15).
- Tracking-link signing and unsubscribe confirmation (ticket 10).
- Batching and the run time budget (ticket 11).
