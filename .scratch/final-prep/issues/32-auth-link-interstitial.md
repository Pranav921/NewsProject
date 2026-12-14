# 32: Email link scanners cannot use up confirmation or password-reset links

**What to build:** An independent review (2026-12-13) found that `app/auth/confirm/route.ts`
verifies the token on GET (`verifyOtp` for `token_hash`, `exchangeCodeForSession` for `code`).
Corporate mail scanners such as Safe Links prefetch every link in an email. With the
`token_hash` email templates that `docs/readiness/PRODUCTION_READINESS.md` recommends, a
prefetch uses up the one-time token, and the reader only ever sees "link expired". A GET that
signs the browser in also lets anyone who sends a victim their own link sign the victim into
the attacker's account.

After this change, opening the link (GET or HEAD) changes nothing. It shows a small branded page
with one clear button, which submits a same-origin POST that verifies the token, as the
unsubscribe page already does.

**Blocked by:** none

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] A GET or HEAD of `/auth/confirm` with any parameters never calls Supabase Auth
  and sets no cookies. A valid-looking link (`token_hash` with a known `type`, or `code`) renders
  a page with one button:
  - "Confirm your email" for `signup`, `email` and `invite`;
  - "Continue to reset your password" for `recovery`;
  - "Confirm your new email" for `email_change`;
  - "Continue" for `magiclink` and `code`.

  The page carries `next` through. Missing or unknown parameters show the existing link-expired
  path. The page does not submit itself.
- [ ] [critical] Clicking the button submits a POST that verifies the token exactly as the GET
  does today: same success redirect with `?auth=confirmed` and `safeNextPath(next)`, same
  failure path, same logging (no tokens or emails in logs). The POST refuses cross-origin
  requests (an `Origin` that does not match the request host, or
  `Sec-Fetch-Site: cross-site`) with the failure path, and verifies nothing. If a Server Action
  is used, its built-in origin check satisfies this.
- [ ] The URL in the email templates does not change:
  `/auth/confirm?token_hash=…&type=…&next=…`. Existing links keep working, with one extra click.
  Password reset still lands on `/account/update-password` with the recovery session that page
  expects.
- [ ] [ui] The page uses the site's existing auth styling. It works at 390 and 1440 px, its
  button is at least 44 px tall, and it has a heading and a short sentence saying what the button
  does. It is `noindex`.
- [ ] Unit tests cover:
  - GET makes no auth calls for each link type;
  - POST verifies `token_hash` and `code`;
  - the cross-origin POST refusal;
  - unknown types;
  - that `next` is still sanitised.

  The backend browser tests (`e2e/backend/auth-journey.spec.ts`, and any other spec that
  follows Mailpit links) click the new button, and assert that a plain GET of a fresh
  confirmation link leaves it usable.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` explains why the templates link to an
  interstitial, and that the `token_hash` templates are still required.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## UI evidence

- `auth-confirm-mobile`: `/auth/confirm` with a signup-type link at 390 px, showing the heading and the "Confirm your email" button.
- `auth-confirm-recovery-desktop`: `/auth/confirm` with a recovery-type link at 1440 px, showing "Continue to reset your password".

## Must not change

- The success and failure destinations, `safeNextPath`, the update-password flow and its
  60-minute recovery rule, sign-up, sign-in and reset request behaviour, and rate limits.

## Decisions

- Lead decision B7 (`docs/readiness/AUTONOMOUS_DECISIONS.md`): one extra click on every auth
  link, in exchange for links that survive mail scanners and cannot be used for sign-in CSRF.

## Constraints

- No new dependencies. Read `node_modules/next/dist/docs/` before choosing between a page plus
  route handler and a Server Action. A segment cannot have both `page.tsx` and `route.ts`.

## Relevant files

- app/auth/confirm/route.ts
- lib/auth-redirect.ts
- lib/supabase/server.ts
- app/unsubscribe
- e2e/backend/auth-journey.spec.ts
- e2e/backend/newsletter-journey.spec.ts
- e2e/backend/helpers.ts
- docs/readiness/PRODUCTION_READINESS.md

## Browser journeys

- e2e/backend/auth-journey.spec.ts
- e2e/backend/newsletter-journey.spec.ts

## Out of scope

- Changing the Supabase email templates in production (the owner does that), or magic-link
  sign-in.
