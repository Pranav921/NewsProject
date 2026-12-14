# 30: An unclear provider response never leads to a second email or a broken email

**What to build:** An independent review (2026-12-13) confirmed a remaining duplicate path left
by ticket 25.
- When Resend may have accepted an email but the run never learns it (the 15 s abort, a network
  error, or a 5xx), `app/api/send-newsletter/route.ts` releases the claim, logs `failed` and
  records no sent articles.
- The cron runs once a day, so the next attempt is usually the next day, with a new
  idempotency key. If the first email was delivered:
  - a weekly subscriber gets a second weekly email one day later;
  - a daily subscriber can get the same stories again;
  - every article link in the delivered email redirects to the homepage, because no sent
    articles were recorded for its send log;
  - analytics count a delivered email as failed.

The review also confirmed that the 240 s run budget cannot be enforced:
- The service-role Supabase client (`lib/supabase/admin.ts`) has no fetch timeout.
- The budget is checked only at the top of the loop, so a run killed at 300 s can claim a
  subscriber and never send, or send and never log.

Resend's documentation says a failed request is not stored against its idempotency key, and a
409 means an earlier request with that key was accepted or is still running. So a retry with the
same key and the same payload is safe: Resend either replays the original acceptance or sends
now.

New behaviour for an unclear outcome (timeout or abort, a network error after the request may
have been sent, or any 5xx):
- Keep the claim. Record the attempt as delivered-but-unconfirmed, using only the statuses and
  columns the code already writes (`sent` with a note such as `provider-response-unknown` in an
  existing error or status field). Write the sent-article rows as for a confirmed send, so links
  work and the stories are not repeated.
- Before the run ends, if the budget allows, retry each unconfirmed subscriber once with the
  same idempotency key and the identical rendered payload:
  - a 2xx, new or replayed, confirms it;
  - a 409 means it was accepted earlier, so it also counts as delivered;
  - anything else stays unconfirmed and is reported.
- A definite rejection (any 4xx other than 409 and 429) still releases the claim, as today.
- After 3 unclear outcomes in a row, the run stops claiming new subscribers, so a provider
  outage affects at most a few readers. The rest stay unclaimed for the next run. The summary
  says why it stopped.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] After an unclear outcome:
  - the subscriber's claim is kept;
  - the send log and the subscription record a delivered-but-unconfirmed attempt, using only
    the existing statuses (`sent`, `failed`, `skipped`) and columns the code already writes;
  - the sent-article rows are written, so the email's links resolve through
    `lib/newsletter-tracking.ts`.

  The next day's run treats the subscriber as sent on that day. A weekly subscriber is not due
  again for 7 days.
- [ ] [critical] Unconfirmed subscribers are retried once before the run ends, budget
  permitting, with the same `Idempotency-Key` and a byte-identical request body:
  - a 2xx or a 409 marks the attempt confirmed;
  - anything else leaves it unconfirmed, listed in the summary.

  No path sends to one subscriber with two different keys on one New York day.
- [ ] A definite rejection (4xx except 409 and 429) releases the claim and logs `failed`, as
  today. The 429 retry and the 409 handling from ticket 25 are unchanged.
- [ ] After 3 consecutive unclear outcomes the run stops claiming new subscribers, and its
  summary reports `stoppedReason: "provider-unavailable"` (or similar) with counts.
- [ ] [critical] The run budget is enforceable:
  - the service-role client uses a bounded fetch (reuse `createSupabaseFetch` from
    `lib/supabase/fetch.ts`, or an equivalent timeout);
  - before claiming each subscriber, the run checks that at least 60 s of the 240 s budget
    remain (enough for a claim, a send with its 429 retry, and the logs);
  - otherwise it stops cleanly without claiming.
- [ ] Unit tests in `tests/newsletter-send.test.mjs`, using the existing fakes, cover:
  - a timeout, then the end-of-run retry receiving a replayed 2xx;
  - a timeout, then the retry receiving a 409;
  - a timeout with a failed retry (claim kept, sent articles written, reported as unconfirmed);
  - the next day's run not sending to that weekly subscriber;
  - a 5xx treated as unclear;
  - a definite 400 still releasing the claim;
  - three unclear outcomes in a row stopping the run with later subscribers unclaimed;
  - the pre-claim budget check;
  - the admin client's fetch being bounded.
- [ ] `PROJECT_OVERVIEW.md`, `docs/readiness/NEWSLETTER_VERIFICATION.md`,
  `docs/FOLLOW_UP_ISSUES.md` and `docs/readiness/PRODUCTION_READINESS.md` describe the
  guarantee exactly: at most one email per subscriber per New York day, and no repeat within
  the subscriber's cadence after an unclear provider response. A provider outage can delay or
  skip a reader's email but never duplicates it. Claims elsewhere that sends "can never" repeat
  are corrected to this wording.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The claim compare-and-set, New York day eligibility and windows, the per-New-York-day
  idempotency key, the 429 retry, delivery modes and the test gate, pagination, the cron
  schedule and the database schema (no new tables, columns or status values).

## Decisions

- Lead decision B5 (`docs/readiness/AUTONOMOUS_DECISIONS.md`): after an unclear response, a
  missed or late email is preferable to a duplicate. The same-key retry recovers most transient
  failures within the run.
- Resend's documentation is the basis for the retry: failed requests are not stored against a
  key, and a 409 means the key was already accepted or is in flight.

## Constraints

- No new dependencies. No live email: tests use the existing fakes.

## Relevant files

- app/api/send-newsletter/route.ts
- lib/supabase/admin.ts
- lib/supabase/fetch.ts
- lib/newsletter.ts
- lib/newsletter-tracking.ts
- tests/newsletter-send.test.mjs
- PROJECT_OVERVIEW.md
- docs/readiness/NEWSLETTER_VERIFICATION.md
- docs/FOLLOW_UP_ISSUES.md
- docs/readiness/PRODUCTION_READINESS.md

## Out of scope

- A queue, more cron runs, or querying Resend for past emails.
