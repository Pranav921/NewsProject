# 40: Auth follow-ups from the security review (sign-up password floor, token out of the URL, rate-limited verify, fewer link types) and a newsletter copy fix

**What to build:** An independent read-only security review of the branch's authentication changes (owner-requested, 2026-12-13) confirmed three low-severity gaps and one piece of avoidable attack surface. Each is small and closes a real path; none changes what a reader sees.

1. **Sign-up has no server-side password floor.** `app/api/auth/signup/route.ts` only checks that a password is present. `update-password` enforces `MIN_PASSWORD_LENGTH` (8) on the server; sign-up relies on the Supabase dashboard setting. If that setting is missed, Supabase's default of 6 applies and a direct POST can create a 6- or 7-character password.
2. **The emailed token is logged twice.** The interstitial's form posts to `/auth/confirm/verify?token_hash=…&type=…`, so the token sits in the POST's URL as well as the GET's. Request logs (Vercel logs and drains) then hold an unused recovery token whenever only a mail scanner opened a reset link. The GET line is unavoidable with emailed links; the POST line is not.
3. **The verify route is the only Supabase Auth route without a rate limit.** A non-browser client (no Origin header) can POST junk tokens without limit, and each becomes a Supabase verify call from the server's IPs.
4. **Link types the app never sends are accepted.** `OTP_TYPES` in `lib/auth-redirect.ts` includes `invite` and `magiclink`. The app never sends either (no `signInWithOtp`, `inviteUserByEmail` or `generateLink`; the runbook configures only Confirm signup, Reset password and Change email). A `magiclink` hash from an attacker's own account is the cleanest way to trick a reader into one click that signs them into the attacker's account.
5. **Copy defect found by ticket 39's UI review (UI2).** On `/newsletter` the introduction reads "…articles you already received.Daily is a once-a-day email…": in `app/newsletter/page.tsx` the sentence ends on one line and `{NEWSLETTER_CADENCE_DESCRIPTION}` starts the next, so JSX drops the space.
6. **Firefox can keep the confirm button disabled (ticket 39 review, unconfirmed minor).** Firefox may restore a form control's dynamically set `disabled` state on reload, or on a Back navigation that skips the back/forward cache. React hydration does not undo that, so `components/SingleUseSubmitButton.tsx` could stay disabled while its state says it is not pending.

**Blocked by:** 39

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `POST /api/auth/signup` refuses a password shorter than `MIN_PASSWORD_LENGTH` before calling Supabase, with the same weak-password response `update-password` uses. The check does not depend on whether the address has an account, so it reveals nothing about accounts. A unit test in `tests/auth-flows.test.mjs` (or the existing sign-up test file) covers a 7-character password (refused, Supabase not called) and an 8-character one (accepted path).
- [ ] [critical] The `/auth/confirm` form posts to `/auth/confirm/verify` with no query string. `token_hash`, `type`, `code` and `next` travel as hidden form fields in the POST body, and the verify route reads them from the form body.
  - Everything the route accepts or refuses stays the same: the cross-origin refusal, unknown or missing parameters going to the link-expired path, `safeNextPath` on `next`, the 303 redirects and `Cache-Control: no-store`.
  - The page itself still verifies nothing on load, works without JavaScript, and keeps ticket 39's single-use button.
  - Unit tests cover a body-carried token, and a token present only in the query string being refused.
- [ ] [critical] The verify route calls the existing `enforceRateLimit` with a new scope `auth-confirm`, before calling Supabase, with the same production fail-closed behaviour as the other auth routes. When the limit trips, the reader is redirected (303) to the link-expired path rather than shown a JSON error. A unit test covers the tripped limit.
- [ ] `OTP_TYPES` no longer accepts `invite` or `magiclink`; `signup`, `email`, `recovery` and `email_change` stay. The confirm page's copy for the removed types goes too. A link with `type=magiclink` or `type=invite` is treated as a dead link (the existing dead-link handling). Tests in `tests/auth-flows.test.mjs` are updated to match.
- [ ] The confirm button cannot come back disabled from browser form restoration. For example, `autoComplete="off"` on the button, or the effect resetting the DOM `disabled` property from state on mount. A unit or browser test, or a short code comment naming the Firefox behaviour, records why.
- [ ] The `/newsletter` introduction has a space between "received." and the cadence sentence. A unit or browser assertion checks the rendered text contains "received. " followed by the cadence description.
- [ ] The backend auth journey (`e2e/backend/auth-journey.spec.ts`) still signs up, confirms, resets the password and signs back in, and still shows the double-click sends exactly one POST.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Must not change

- The interstitial's wording, layout and button labels, apart from removing the copy for the two dropped link types.
- The login, reset-password and update-password routes' behaviour, responses and rate-limit scopes.
- `lib/ratelimit.ts` behaviour for existing scopes.

## Decisions

- Ticket 32 made emailed links single-use by POST (decision B7); ticket 39 made the button single-use. This ticket keeps both and only changes where the POST carries its parameters.
- The owner asked for material auth risks to be reviewed and explained; these four are the confirmed, cheap fixes. Design-level points from the same review (a "signed in as" notice, HttpOnly/Secure session cookies, timing differences in reset and sign-up) are documented, not built.

## Constraints

- No new dependencies. The confirm page stays a server component apart from ticket 39's small client button.

## Browser journeys

- e2e/backend/auth-journey.spec.ts
- e2e/smoke.spec.ts
- e2e/newsletter-signup.spec.ts

## Relevant files

- app/api/auth/signup/route.ts
- app/api/auth/update-password/route.ts
- lib/auth-messages.ts
- app/auth/confirm/page.tsx
- app/auth/confirm/verify/route.ts
- components/SingleUseSubmitButton.tsx
- lib/auth-redirect.ts
- lib/ratelimit.ts
- tests/auth-flows.test.mjs
- app/newsletter/page.tsx
- e2e/backend/auth-journey.spec.ts
