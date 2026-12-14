# 14: Sign-up confirmation, password reset and a real sign-in form

**What to build:** New readers can create an account, confirm it and recover it.

- **Confirmation.** The emailed link lands on a callback route that creates the session and says
  the email is confirmed. Today there is no callback, so the link likely lands on `/?code=…`
  signed out with no message.
- **Password reset.** "Forgot password?" sends a reset email (with the same answer whether or not
  the account exists) and lets the reader set a new password.
- **The sign-in panel.** It becomes a real form: Enter submits, password managers get the right
  autocomplete hints, focus moves sensibly, and errors are plain-language messages that do not
  reveal whether an email is registered.

**Blocked by:** 13

**Status:** ready-for-agent

**Risk:** high

**Size:** medium

**Milestone:** no

**Before and after:** no

## Acceptance criteria

- [ ] [critical] `app/auth/confirm/route.ts` handles `?code=` (PKCE `exchangeCodeForSession`) and `?token_hash=&type=` (`verifyOtp`).
  - On success it redirects to a same-origin `next` path (default `/`, and only relative paths starting with a single `/`) with a one-time "Email confirmed" notice.
  - On failure it redirects to `/` with the auth panel open and "This link has expired or was already used. Sign in or request a new link."
  - Sign-up passes `emailRedirectTo` built from `APP_BASE_URL` + `/auth/confirm`.
  - Unit tests cover code success, token success, failure, and an open-redirect attempt (`next=//evil.example`, `next=https://evil.example`).
- [ ] [critical] Password reset:
  - The panel's "Forgot password?" posts to `/api/auth/reset-password`. The route is rate-limited like login and calls `resetPasswordForEmail` with a redirect to `/auth/confirm?next=/account/update-password`. It always answers 200 "If an account exists for that email, we've sent a reset link."
  - `/account/update-password` requires the recovery session, sets the new password (minimum 8 characters, with confirmation), and then shows success.
  - Unit tests cover the uniform response, the rate limit and the validation.
- [ ] [critical] Login and sign-up never return raw provider messages. Known cases map to fixed messages: wrong credentials, unconfirmed email, weak password, rate-limited. Everything else gets "Something went wrong. Try again." A sign-up for an existing address returns the same response as a new sign-up. Unit tests cover each mapping.
- [ ] [ui] The auth panel is a `<form>`: Enter submits and the submit button has `type="submit"`.
  - Autocomplete: sign-in `email` / `current-password`; sign-up `email` / `new-password`.
  - Opening the panel moves focus to its first field. After success, focus goes to the account control.
  - Errors are announced by a polite live region.
  - There are no serious or critical axe violations in the open panel at 390 px and 1440 px.
- [ ] [critical] `e2e/backend/auth-journey.spec.ts` with a unique `kicker-e2e+…@example.test` identity:
  1. Sign up through the UI.
  2. Read the confirmation email from the local Mailpit API.
  3. Open its link and assert a signed-in state plus the "Email confirmed" notice.
  4. Sign out.
  5. Request a reset; read the reset email; set a new password.
  6. Sign in with the new password using the Enter key.
  7. Clean up with `scripts/e2e-identity.mjs`.

  The local stack enables email confirmations.
- [ ] `docs/readiness/PRODUCTION_READINESS.md` (create it if missing) lists the production Supabase Auth settings the owner must confirm:
  - Confirm email on;
  - custom SMTP configured (the default SMTP only delivers to team members);
  - Site URL `https://www.kicker.news`;
  - redirect allowlist containing `https://www.kicker.news/auth/confirm`;
  - minimum password length 8;
  - email templates.
- [ ] [critical] [checks] `npm test` passes
- [ ] [checks] `npm run lint` passes

## Checks

- e2e_full

## Must not change

- Session cookies and the session policy.
- Rate-limit keys for login and sign-up.
- Account deletion.
- The visual identity of the panel: same layout and colours, adding only the "Forgot password?" link and messages.

## Relevant files

- components/AuthPanel.tsx
- components/PublicNewsView.tsx
- app/api/auth/login/route.ts
- app/api/auth/signup/route.ts
- lib/supabase/server.ts
- lib/ratelimit.ts
- e2e/supabase/config.toml

## Browser journeys

- e2e/smoke.spec.ts
- e2e/a11y.spec.ts

## UI evidence

- `auth-panel-signin-mobile`: auth panel open at 390 px in sign-in mode, showing focus on the email field and the "Forgot password?" link.
- `auth-panel-error-desktop`: auth panel at 1440 px after wrong credentials, showing the plain-language error.

## Security

- `next` is restricted to same-origin relative paths.
- Reset and sign-up responses do not reveal account existence.
- No email addresses in logs.

## Out of scope

- Social login.
- CAPTCHA.
- Changing production Supabase settings (owner).
