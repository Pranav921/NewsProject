# 31: The newsletter promises only what it can deliver, and its selection uses the whole window

**What to build:** An independent review (2026-12-13) confirmed three newsletter-content defects.

1. **The weekly email cannot contain a week of stories, but says it does.**
   - Stories come only from the live RSS snapshot taken at send time (`lib/rss.ts`). The code
     stores no articles.
   - The `all_missed` mode keeps the 40 newest stories (`lib/personalization.ts`). Across about
     15 busy feeds, that covers hours, not a week.
   - The email nevertheless says "This week's headlines" and "N stories from the past week"
     (`lib/newsletter.ts`).
   - The "see all" link goes to the homepage, which shows the same live snapshot.
2. **Stories are lost for good at the window edge.** The `published > last_sent_at` filter
   (`filterArticlesForNewsletterWindow` in `lib/newsletter.ts`) drops any story published before
   the previous run that the previous run did not have: a feed that failed on a cold function, or
   a publisher's late or backdated item. The 8-day sent history already prevents repeats.
3. **Automated clicks drive personalization.** Link scanners (for example Safe Links) fetch
   every link in an email. Each fetch records a click (`lib/newsletter-tracking.ts`), so one
   scanned email can pass `PERSONALIZATION_MIN_UNIQUE_CLICKS = 5`, and personalization is then
   driven by noise.

A true week of stories needs an article store (a new table or a Redis archive, written more often
than once a day). That is a schema and architecture decision for the owner (decision D8 in
`docs/readiness/PRODUCTION_READINESS.md`), so it is not built here.

**Blocked by:** 30

**Status:** ready-for-agent

**Risk:** medium

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The email's subject, heading and summary line describe the stories actually
  included, never a period the stories do not span:
  - the summary is built from the oldest and newest included publish times, for example
    "12 stories published since Tuesday" or "since yesterday";
  - weekly emails no longer say "from the past week" or "This week's headlines" unless the
    included stories span at least 6 days;
  - the subject may still say "Weekly" or "Daily" as the cadence name.

  Unit tests cover a snapshot spanning 8 hours, 2 days and 7 days, for both cadences.
- [ ] For weekly emails, selection spreads across the window: stories are taken round-robin
  across the New York calendar days present (newest first within each day), with at most a
  fixed number per source, up to the existing 40-story cap. Daily selection and the
  personalized mode's ranking are unchanged except for the click filter below. Unit tests show
  that a weekly email from a snapshot spanning 3 days includes stories from all 3.
- [ ] The window starts 6 hours before `last_sent_at` (still capped at 2 days daily and 7 days
  weekly), so a story the previous run missed can still be included. The existing sent history
  still excludes anything this subscriber already received. Unit tests cover:
  - a late story published 2 hours before the previous send and absent from it, which is now
    included;
  - an already-sent story, which stays excluded.
- [ ] The "see all" link text describes where it goes, for example "See the latest headlines on
  Kicker News", not "all stories from this email".
- [ ] The Weekly option's description on `/newsletter`, the newsletter signup form and Account
  settings promises a weekly email of top stories from the reader's sources, not a complete
  week. Daily's description stays accurate.
- [ ] Personalization ignores automated clicks: clicks from one email (one send log) on 3 or more
  distinct links within 10 seconds do not count toward the unique-click threshold or the
  ranking. Click events are still recorded and still redirect as today. Unit tests cover:
  - a 40-link burst in 3 seconds, which does not count;
  - a person's 2 clicks a minute apart, which count;
  - a burst followed later by a genuine click, of which only the genuine click counts.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The 40-story cap, the "see all" destination, the 2-day and 7-day caps, the 8-day sent
  history, ticket 30's delivery behaviour, the tracking routes' responses and the schema.

## Decisions

- Lead decision B6 (`docs/readiness/AUTONOMOUS_DECISIONS.md`): make the copy honest and spread
  the selection now; leave the article store (true weekly coverage) to the owner as D8, because
  it needs a schema or infrastructure decision.

## Constraints

- No new dependencies, tables or columns.

## Relevant files

- lib/newsletter.ts
- lib/personalization.ts
- lib/newsletter-tracking.ts
- app/api/send-newsletter/route.ts
- app/newsletter/page.tsx
- components/NewsletterSignup.tsx
- components/AccountSettings.tsx
- tests/newsletter-send.test.mjs

## Out of scope

- Storing articles, more frequent cron runs, or a newsletter archive page.
