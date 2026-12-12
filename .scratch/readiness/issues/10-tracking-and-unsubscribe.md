# 10: Trustworthy newsletter tracking links and scanner-safe unsubscribe

**What to build:** Newsletter links can no longer be abused. Today:

- The click-tracking endpoint redirects to any URL (an open redirect), and the legacy
  `/api/email-click` does no checks at all.
- Anyone can forge open and click events for any subscriber, because the subscription id, email
  and article come from the query string. Forged clicks feed analytics and personalization.
- Email addresses travel in tracking URLs.
- A plain GET of the unsubscribe link unsubscribes immediately, so corporate link scanners can
  unsubscribe readers who never clicked.

After this change, a tracking link records and redirects only for an article that was actually
sent in that email. The subscriber is derived from the send log. Unsubscribing from a link needs
an explicit confirmation, while mail clients' one-click unsubscribe keeps working.

**Blocked by:** 09

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] New tracking URLs carry only the send log id plus, for clicks, the destination URL. They carry no email address or subscription id.
  - `/api/newsletter/click` looks up the send log. It records a click and redirects (302) only when the destination is:
    - an article recorded in `newsletter_sent_articles` for that send log, or
    - a sponsor CTA URL from the newsletter sponsor environment variables, or
    - the `APP_BASE_URL` homepage.
  - The click's subscription id and email come from the send log, never from the query string.
  - Any other destination, an unknown send log, or a lookup error redirects to the `APP_BASE_URL` homepage with nothing recorded.
  - Links in emails already sent (old format, with `subscriptionId` and `email` parameters) follow the same rules, and those parameters are ignored.
  - Unit tests cover: a valid click; a foreign URL; a valid URL with a send log id from another email; an unknown send log; old-format links; a lookup error.
- [ ] [critical] `/api/newsletter/open` records an open only for an existing send log, deriving the subscription id and email from it. It always returns the tracking pixel, with no-store headers. Unit tests cover a known and an unknown send log.
- [ ] [critical] The legacy `/api/email-click` applies the same destination rules (or redirects to the homepage). The legacy `/api/email-open` returns the pixel without recording. No route redirects to an arbitrary URL. Unit tests prove it.
- [ ] [critical] A GET or HEAD of the unsubscribe link changes nothing. It shows a confirmation page with an "Unsubscribe" button that submits a POST.
  - A confirmed submission deactivates the subscription and shows the success page.
  - The RFC 8058 one-click POST to the `List-Unsubscribe` URL still deactivates and returns its existing status codes (200, 400, 404, 500).
  - Invalid, unknown and error cases show matching headings; there is no "You have been unsubscribed" heading on failure.
  - A database error shows "try again later" rather than "invalid link".
  - Unit tests cover GET (no write), HEAD (no write), form POST, one-click POST, and an unknown token.
- [ ] Auth routes no longer log email addresses (`app/api/auth/login/route.ts`, `app/api/auth/signup/route.ts`). New log lines contain no email addresses or tokens.
- [ ] [owner] The privacy page lists the data collected (account email, newsletter preferences, saved stories, and newsletter opens and clicks with IP address and user agent), the processors (Supabase, Resend, Vercel, Upstash, Sentry) and how to request deletion. The owner confirms the wording and the retention statement before launch.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The `List-Unsubscribe` and `List-Unsubscribe-Post` headers and the token format.
- Click analytics and personalization inputs for genuine clicks.
- Delivery behaviour from tickets 01–03 and 09.

## Decisions

- The send log id (a random UUID that appears only in that email) is the capability for tracking links. Validating against the sent-article rows removes the need for a new signing secret.
- No database migration. If `email_send_logs.id` turns out not to be a UUID in production, the owner is told before deploying (owner check).

## Relevant files

- app/api/newsletter/click/route.ts
- app/api/newsletter/open/route.ts
- app/api/email-click/route.ts
- app/api/email-open/route.ts
- app/api/unsubscribe/route.ts
- app/unsubscribe/success/page.tsx
- lib/newsletter.ts
- app/privacy/page.tsx
- app/api/auth/login/route.ts
- app/api/auth/signup/route.ts
- tests/newsletter-routes.test.mjs

## Browser journeys

- e2e/smoke.spec.ts

## Security

- This closes the open redirect (KN-20), the forged events (KN-21) and scanner unsubscribes (KN-22).
- It also removes email addresses from tracking URLs and auth logs (KN-37).

## Out of scope

- Signed (HMAC) tracking URLs.
- Per-subscription click rate limits.
- Data-retention jobs.
