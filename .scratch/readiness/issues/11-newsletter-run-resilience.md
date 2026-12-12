# 11: Newsletter runs that finish, scale past 1,000 rows and report failures

**What to build:** A newsletter run can no longer silently stop part-way or hide a failure.

**How the run is processed:**

- It processes subscribers least-recently-sent first, within a time budget, and reports how many
  remain.
- It reads subscriptions and click history in pages, past Supabase's 1,000-row cap. Click
  history is read only for the subscribers being processed, not the 500 most recent clicks across
  everyone.
- It retries one provider rate limit with the same idempotency key.
- It checks its configuration before touching any subscriber.

**How a failure becomes visible:**

- Each run reports to Sentry Crons (in progress, ok, error), so a missed or failed run raises an
  alert.
- The newsletter health endpoint says whether the test-address gate is active and when the last
  successful send happened.

**Blocked by:** 10

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] Before any subscriber is processed, the run validates `APP_BASE_URL` (an absolute http(s) URL) and the variables its mode needs. If either check fails, it returns 500 with an error log and makes no writes and no provider call. A unit test covers a missing `APP_BASE_URL`, with zero writes.
- [ ] [critical] The route exports `maxDuration = 300`.
  - The run starts no new subscriber once 240 s have elapsed. The cutoff is injectable through the module's clock for tests.
  - Subscribers are processed in ascending `last_sent_at`, never-sent first.
  - The summary includes `remaining`. The response is HTTP 500 when `remaining > 0`.
  - A unit test with a fake clock shows the cutoff, the ordering and `remaining`.
- [ ] [critical] Subscriptions are read in pages of 1,000 until exhausted. Click history used for personalization is queried only for the current subscriber or batch, so one subscriber's clicks can never be truncated by others'. Unit tests cover 1,001+ subscriptions, and a subscriber whose clicks would fall outside a global 500-row window.
- [ ] [critical] A provider 429 response is retried once, after the `Retry-After` delay (capped at 10 s, defaulting to 2 s), with the same `Idempotency-Key`. A second failure is recorded as today's provider failure. A unit test covers a 429 followed by success, and a 429 followed by 429.
- [ ] When Sentry is enabled, the run sends a Sentry Crons check-in for monitor slug `newsletter-send` with schedule `0 13 * * *` (UTC): `in_progress` at the start, then `ok` or `error`. The run is `error` when the response status is not 2xx. Check-ins carry no email addresses. With Sentry disabled nothing is sent. A unit test with a stubbed SDK covers both outcomes.
- [ ] `/api/health/newsletter` keeps its current fields and adds:
  - `testGateActive` (a boolean: `TEST_NEWSLETTER_EMAIL` is set);
  - `deliveryMode` (as resolved by ticket 01);
  - `lastSuccessfulSendAt` (the newest `email_send_logs.sent_at` with status `sent`, or null).

  It returns 503 with `ok: false` when the database cannot be read. It exposes no addresses or ids. Unit tests cover all three cases.
- [ ] `PROJECT_OVERVIEW.md` §10 and the README describe the time budget, the Crons monitor, the health fields, and Resend plan limits as an owner check.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Eligibility, window, cap, claim and idempotency from tickets 03 and 09.
- Delivery modes from tickets 01–02.
- The cron schedule in `vercel.json`.

## Decisions

- Remaining subscribers are not re-run automatically on the same day, because a second cron is a schedule change that needs the owner. Remaining work is reported, and the Crons monitor raises it as an error.

## Relevant files

- app/api/send-newsletter/route.ts
- app/api/health/newsletter/route.ts
- lib/newsletter-delivery-mode.ts
- lib/sentry.ts
- tests/newsletter-send.test.mjs
- tests/newsletter-routes.test.mjs
- PROJECT_OVERVIEW.md
- README.md

## Security

- Health output contains only booleans, a mode name and a timestamp.
- New log lines contain no email addresses or tokens.

## Out of scope

- Parallel sending.
- A second cron or a queue.
- Sentry event grouping (ticket 12).
