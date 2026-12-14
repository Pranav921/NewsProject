# 03: Exactly-once newsletter delivery per subscriber

**What to build:** A subscriber can no longer receive the same newsletter twice. This holds in three
situations:

- Two runs overlap (a cron run and a manual targeted send).
- The provider succeeds but the follow-up database writes fail.
- Two runs race to create an unsubscribe token.

The guard against re-sending already-sent articles fails closed, and row limits no longer
truncate it.

**Blocked by:** 02

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (newsletter delivery safety)

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Before the provider is called for a subscriber, the run atomically claims that subscription with a conditional update. The update sets `last_sent_at` to the run's timestamp only if `last_sent_at` still holds the value read at the start of the run, or is still null.
  - If no row is updated, the run skips the subscriber with reason `claimed-by-another-run` and makes no provider call.
  - The provider `Idempotency-Key` is derived from the subscription id and the claim timestamp, with no random component.
  - A test runs two concurrent invocations of the real route over the same eligible subscriber, through the vm harness, against an in-memory database whose conditional update is atomic. The test shows exactly one provider call.
- [ ] [critical] If the provider call fails (error response, network error or timeout), the claim is released. `last_sent_at` is restored to its previous value, but only if it still holds this run's claim value. The failure is recorded as today, so a later run can still deliver.
- [ ] [critical] If the provider call succeeds but writing the send log, the sent-article rows or the final subscription status fails:
  - The claim stays.
  - A second run that day makes no provider call for that subscriber.
  - The summary counts that subscriber in a new `partial` field.

  The run returns HTTP 500 with the same JSON summary in two cases: `partial > 0`, or at least one send was attempted and none succeeded. Otherwise it returns 200 as today.
- [ ] [critical] The unsubscribe token in the email always equals the token stored on the subscription. When the guarded token write updates no row, the run re-reads the stored token and uses it. A test with a concurrent writer that sets a different token first proves it.
- [ ] [critical] The sent-history lookup reads only that subscription's rows with `sent_at` in the last 8 days, in pages of at most 1,000 rows until exhausted.
  - On a lookup error, the subscriber is skipped and logged with reason `sent-history-unavailable`, and no provider call is made.
  - Tests cover a lookup error.
  - Tests also cover more than 1,000 history rows spread across pages, all of which are excluded from selection.
- [ ] `PROJECT_OVERVIEW.md` §10.3 and §10.5 and KN-REL-004 in `docs/FOLLOW_UP_ISSUES.md` describe the real guarantees.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Eligibility rules, article selection, rendering and headers, apart from the `Idempotency-Key` value.
- The dry-run, capture and live modes from tickets 01–02. Dry-run makes no database writes, so it does not claim.
- `?email=` targeted sends and the `TEST_NEWSLETTER_EMAIL` gate.
- When there is no concurrency and no failure: one email per eligible subscriber, with logs and sent-article rows written as today.

## Decisions

- The claim is a compare-and-set on the existing `last_sent_at` column, so no database migration is needed.
- A unique index on `newsletter_sent_articles(subscription_id, article_link)` would add defence-in-depth. It is a production migration, so it is left to the owner.

## Constraints

- No new dependencies and no schema changes.
- No more database round trips per subscriber than today, apart from the claim and the release-on-failure.

## Relevant files

- app/api/send-newsletter/route.ts
- tests/newsletter-send.test.mjs
- tests/newsletter-deduplication.test.mjs
- PROJECT_OVERVIEW.md
- docs/FOLLOW_UP_ISSUES.md

## Verification

- Extend the vm harness with an in-memory Supabase fake that supports the filters the route uses (`eq`, `is`, `gte`, `order`, `range`) and atomic conditional updates.

## Security

- No secrets or email addresses in new log lines.

## Out of scope

- Frequency semantics, the article window and the email size cap (ticket 09).
- Batching, concurrency and `maxDuration` (ticket 11).
