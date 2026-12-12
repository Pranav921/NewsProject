# 02: Local capture delivery mode and provider timeout

**What to build:** A `capture` delivery mode sends the exact provider request to a local capture
server, so end-to-end tests can inspect real newsletter emails without sending them. The provider
request also gets a timeout, so one slow call can no longer stall a run.

**Blocked by:** 01

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `NEWSLETTER_DELIVERY_MODE=capture` sends the identical provider request (same JSON body and headers) to `${RESEND_API_BASE_URL}/emails` instead of `https://api.resend.com/emails`, and performs the normal database writes.
- [ ] [critical] Capture is refused before any subscriber is processed (non-2xx, error-level log, nothing sent, nothing written) in any of these cases:
  - `VERCEL_ENV=production`
  - `RESEND_API_BASE_URL` is missing
  - its protocol is not `http:` or `https:`
  - its hostname is not `localhost`, `127.0.0.1` or `[::1]`
- [ ] The provider request has a 15-second timeout. A timeout counts as that subscriber's failure, is recorded the same way as other provider failures, and the run continues with the next subscriber.
- [ ] `.env.example` documents `RESEND_API_BASE_URL` (empty value, with a comment). The README newsletter section describes capture mode.
- [ ] Unit tests cover:
  - capture to a loopback URL (request body and headers equal to the live request)
  - capture refused for a non-loopback host
  - capture refused for a non-http protocol
  - capture refused in production
  - a provider timeout recorded as a failure while the next subscriber is still processed
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Live and dry-run behaviour from ticket 01.
- The production provider URL and request.

## Constraints

- No new dependencies. Use `AbortSignal.timeout`.

## Relevant files

- app/api/send-newsletter/route.ts
- tests/newsletter-send.test.mjs
- .env.example
- README.md

## Security

- Capture never runs in production and never targets a non-loopback host, so captured
  subscriber data cannot leave the machine.

## Out of scope

- The capture server itself and the browser end-to-end suite (a later ticket).
- Exactly-once delivery (ticket 03).
