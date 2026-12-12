# 15: Honest newsletter signup and preferences (Daily or Weekly)

**What to build:** Signing up for and managing the newsletter works for every visitor and only
offers what the product delivers.

- **Signed-out visitors** to `/newsletter` see an account call-to-action instead of a form that
  fails with "must be logged in".
- **Signed-in subscribers** choose Daily or Weekly. The email field shows their account address,
  read-only.
- **Resubscribing** keeps their article mode and format and never fails.
- **Copy:** placeholder text such as "Newsletter sending can be added later" is gone.

**Blocked by:** 14

<!-- Signed-in states need the isolated local backend and its auth fixture from ticket 13, and the auth flows from ticket 14. -->

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** yes (newsletter correctness)

**Before and after:** yes

## Acceptance criteria

- [ ] [critical] The newsletter signup (`components/NewsletterSignup.tsx`), the account settings (`components/AccountSettings.tsx`) and `/newsletter` offer exactly two cadences, Daily and Weekly. A subscription stored as `hourly` or `custom` displays as Daily, and saving it stores `daily`. The custom-hours input is gone.
- [ ] [critical] The subscribe and subscription APIs accept only `daily` or `weekly` for new writes. Any other value gets a 400 that names the field. Unit tests cover:
  - acceptance of both values;
  - rejection of `hourly`, `custom` and garbage;
  - a stored legacy value round-tripping as daily.
- [ ] [critical] Resubscribing after an unsubscribe keeps the stored article mode and email format. It succeeds for a row that was `custom` and stores `daily`. Unit tests cover both. The existing unsubscribe-token reuse and sent history are unchanged.
- [ ] [critical] Signed-out visitors to `/newsletter` see what the newsletter is, plus a "Create a free account" action and a "Sign in" action that open the existing auth panel. There is no submittable newsletter form. Signed-in visitors see their account email as read-only text. The server keeps using the session email; a client-supplied email is ignored as today.
- [ ] Success and status copy describe real behaviour. "can be added later", "Get ready for future email updates" and "can be wired next" no longer appear for newsletter flows. Account settings copy states the 40-story cap and the "see all" link.
- [ ] [ui] Form fields have visible labels, a visible focus indicator with at least 3:1 contrast, 16 px text on mobile (no iOS zoom), and errors and success announced through a polite live region. The frequency control is a labelled radio group or select. There are no axe violations of serious or critical impact on `/newsletter` (signed out) or `/account` (signed in, through the e2e fixture).
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- Delivery behaviour from tickets 01–03 and 09.
- Auth, the account deletion flow and other account settings.
- The visual identity: same fonts, colours and card styles.

## Decisions

- Owner decision D2: Daily and Weekly only. Legacy values are treated as Daily, with no database migration. A legacy row is rewritten to `daily` only when its owner saves or resubscribes.

## Relevant files

- components/NewsletterSignup.tsx
- components/AccountSettings.tsx
- app/newsletter/page.tsx
- app/account/page.tsx
- app/api/newsletter/subscribe/route.ts
- app/api/newsletter-subscriptions/route.ts
- lib/newsletter-subscription-settings.ts
- app/email-analytics/page.tsx
- tests/newsletter-routes.test.mjs

## Browser journeys

- e2e/smoke.spec.ts
- e2e/a11y.spec.ts
- e2e/newsletter-signup.spec.ts

## UI evidence

- `newsletter-signed-out-mobile`: `/newsletter` at 390 px, signed out. Shows the account call-to-action and no form.
- `newsletter-signed-out-desktop`: `/newsletter` at 1440 px, signed out. Same as the mobile state.
- `newsletter-form-error-mobile`: the signed-in form at 390 px after a failed save. The error text is visible and labelled.
- `account-newsletter-desktop`: `/account` newsletter settings at 1440 px. Shows only Daily and Weekly, the read-only email and the cap note.

## Security

- The server derives the subscriber email from the session only.
- Writes continue to check `getUser()`.

## Out of scope

- The advertise form, which waits on an owner decision about where inquiries go.
- Password reset and sign-up confirmation (ticket 14).
