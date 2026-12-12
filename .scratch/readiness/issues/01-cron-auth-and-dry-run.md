# 01: Cron authentication everywhere and dry-run by default outside production

**What to build:** The newsletter send endpoint can no longer be triggered without the cron secret
in any environment. Every run resolves an explicit delivery mode before it touches any subscriber.
Production stays `live` with unchanged behaviour. Everywhere else the default is `dry-run`, which
makes no provider call and no database writes. Local runs are then safe even though `.env.local`
points at production.

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `GET /api/send-newsletter` returns 401, and sends and writes nothing, unless the request carries `Authorization: Bearer <CRON_SECRET>` matching the configured secret. This holds in every environment, including `NODE_ENV=development`. When `CRON_SECRET` is unset or empty, the endpoint always returns 401. The comparison is constant-time (`crypto.timingSafeEqual` on equal-length buffers; a length mismatch is a plain rejection).
- [ ] [critical] A delivery mode (`live` or `dry-run`) is resolved once per run, before any subscriber is loaded, by a small exported pure helper (for example `resolveNewsletterDeliveryMode(env)`). When `VERCEL_ENV=production` and `NEWSLETTER_DELIVERY_MODE` is unset, the mode is `live` and production behaviour is unchanged: the same recipients, eligibility, article selection, email content and headers, database writes and response summary fields as today.
- [ ] [critical] When `VERCEL_ENV` is not `production` and `NEWSLETTER_DELIVERY_MODE` is unset, the mode is `dry-run`. Dry-run makes no request to the email provider and no database writes: no unsubscribe-token writes, send logs, sent-article rows or subscription updates. The response lists, for each subscriber considered, the subscription id, eligibility decision and reason, article count, subject line and HTML byte size, and contains no email addresses.
- [ ] [critical] `NEWSLETTER_DELIVERY_MODE=live` outside `VERCEL_ENV=production` is honoured only when `TEST_NEWSLETTER_EMAIL` is also set, and then delivers only to that address. Otherwise the run is refused before any subscriber is processed (non-2xx, error-level log, nothing sent or written). The run is also refused, with an error-level log and a non-2xx response and never a silent dry-run, when `VERCEL=1` but `VERCEL_ENV` is empty or missing, or when `NEWSLETTER_DELIVERY_MODE` has an unknown value.
- [ ] Unit tests (extending the vm harness in `tests/newsletter-send.test.mjs` or a new `tests/newsletter-delivery-mode.test.mjs`) cover all of the following:
  - development without a header → 401
  - `CRON_SECRET` unset → 401
  - wrong secret → 401
  - production default is live with an unchanged provider request
  - non-production default dry-run makes zero provider fetches and zero database write calls
  - live outside production without a test address is refused
  - live outside production with a test address only delivers to it
  - `VERCEL=1` without `VERCEL_ENV` is refused
  - an unknown mode is refused
- [ ] `.env.example` documents `NEWSLETTER_DELIVERY_MODE` (empty value, with a comment). The README newsletter section states that local runs default to dry-run and that live email is never sent from a local machine except to `TEST_NEWSLETTER_EMAIL`.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Production delivery behaviour, as described above, when the new variables are unset.
- `?email=` targeted-send semantics: same authorization, same eligibility rules.
- The `TEST_NEWSLETTER_EMAIL` gate semantics in production.
- Email rendering, unsubscribe headers and tracking URLs.

## Decisions

- Dry-run is the default outside production, because `.env.local` holds production Supabase and
  Resend credentials.
- When the environment can't be identified, the run fails loudly instead of silently skipping
  production sends.

## Constraints

- No new dependencies. Use `node:crypto` for the constant-time comparison.
- Keep the route's existing structure.
- Never log secrets, tokens or email addresses in new log lines.

## Relevant files

- app/api/send-newsletter/route.ts
- tests/newsletter-send.test.mjs
- tests/newsletter-routes.test.mjs
- .env.example
- README.md

## Verification

- Use the vm harness pattern in `tests/newsletter-send.test.mjs`, with an injected `fetch` and a
  fake Supabase client that records every write call.
- Never start a dev server or call `/api/send-newsletter` against real configuration.

## Security

- This closes a path where `npm run dev` plus one unauthenticated GET emails every production
  subscriber.
- No real credentials and no network access in tests.

## Out of scope

- The local capture mode and the provider timeout (ticket 02).
- Exactly-once delivery (ticket 03).
- Frequency semantics, the article window and email size (ticket 04).
- Tracking and unsubscribe (ticket 05).
- Monitoring (ticket 06).
