# 25: Same-day retries can never send a second email

**What to build:** The release review found a remaining duplicate-email path (audit KN-REL-004,
ticket 03's approved goal: at most one newsletter per subscriber per New York day). When Resend
times out or the network fails, the outcome is unknown, and the run releases its claim so a later
run can deliver. But the `Idempotency-Key` is built from the claim timestamp
(`newsletter-${subscription.id}-${claimedAt}` in `app/api/send-newsletter/route.ts`), so a later
same-day run sends with a new key. If the first email did go out, the reader gets it twice.

After this change the key depends only on the subscriber and the New York calendar day. Resend
deduplicates any same-day retry (keys last 24 hours), so releasing the claim after an unknown
outcome becomes safe.

**Blocked by:** 21

**Status:** ready-for-agent

**Risk:** high

**Size:** tiny

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] The `Idempotency-Key` for a subscriber is derived from the subscription id and the run's New York calendar day (for example `newsletter-<id>-<YYYY-MM-DD>`, computed in `America/New_York` with the existing helpers in `lib/newsletter.ts`), never from the claim timestamp. Every attempt for one subscriber on one New York day carries the same key: the 429 retry, and any later same-day run after a released claim.
- [ ] [critical] When Resend answers with an idempotency conflict (HTTP 409, such as `invalid_idempotent_request` or `concurrent_idempotent_requests`), the run sends nothing more for that subscriber, keeps its claim, logs the attempt as `skipped` with the reason `idempotency-conflict`, and counts it in the run summary. It is not counted as sent or failed.
- [ ] A definite rejection (another 4xx) and an unknown outcome (timeout or network error) still release the claim, as today.
- [ ] Unit tests in `tests/newsletter-send.test.mjs` cover:
  - the same key for two runs on the same New York day with different claim timestamps, and different keys on consecutive New York days, including runs at 23:30 and 00:30 New York time;
  - a timeout, then a second same-day run that sends with the same key;
  - a 409 idempotency conflict: nothing more sent, `skipped` logged, claim kept;
  - the 429 retry still reusing the key.
- [ ] `PROJECT_OVERVIEW.md` describes the new key wherever it describes the old one.
- [ ] The `storyCount` comment in `e2e/support/test.ts` describes the current breakpoint behaviour (the release review found it still says the counter is hidden from 768 to 1279 px).
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Claim and compare-and-set behaviour, New York day eligibility, the 240 s budget, pagination, the one 429 retry, delivery modes, the test gate and the cron schedule.

## Decisions

- Ticket 03's approved goal (exactly once per subscriber per day) decides this; the release review offered this fix or an owner-accepted risk, and the lead chose the fix (decision A8 in `docs/readiness/AUTONOMOUS_DECISIONS.md`).

## Constraints

- No new dependencies. No live email: tests use the existing fakes.

## Relevant files

- app/api/send-newsletter/route.ts
- lib/newsletter.ts
- tests/newsletter-send.test.mjs
- e2e/support/test.ts
- PROJECT_OVERVIEW.md

## Out of scope

- More retries, a queue, or a change to the cron schedule.
